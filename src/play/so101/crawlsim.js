// SO-101 crawler drive sim, ported from the Python project (crawl/env.py, crawl/servo.py,
// deploy/runtime.py, deploy/drive.py, deploy/mirror.py). Physics is MuJoCo (WebAssembly); the
// policy is a 2x64 tanh MLP trained with PPO in the Python sim. No imports: pass `mujoco` in.

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class Policy {
  constructor(p) {
    this.mean = Float32Array.from(p.obs_mean);
    this.istd = Float32Array.from(p.obs_var, (v) => 1 / Math.sqrt(v + 1e-8));
    this.clip = p.clip_obs;
    this.W = [p.W0, p.W1, p.W2].map((w) => ({ rows: w.length, cols: w[0].length, d: Float32Array.from(w.flat()) }));
    this.b = [p.b0, p.b1, p.b2].map((b) => Float32Array.from(b));
  }
  layer(i, x, act) {
    const { rows, cols, d } = this.W[i], b = this.b[i], y = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
      let s = b[r];
      for (let c = 0; c < cols; c++) s += d[r * cols + c] * x[c];
      y[r] = act ? Math.tanh(s) : clamp(s, -1, 1);
    }
    return y;
  }
  act(obs) {
    const x = new Float32Array(obs.length);
    for (let i = 0; i < obs.length; i++) x[i] = clamp((obs[i] - this.mean[i]) * this.istd[i], -this.clip, this.clip);
    return this.layer(2, this.layer(1, this.layer(0, x, true), true), false);
  }
}

// left-right mirror (y -> -y): pan and wrist roll flip, gravity y, gyro x/z, heading error flip
const FLIP_J = [-1, 1, 1, 1, -1, 1];
const OBS_SIGN = [...FLIP_J, ...FLIP_J, ...FLIP_J, ...FLIP_J, 1, -1, 1, -1, 1, -1, -1, 1];
export const mirrored = (policy) => ({ act: (o) => policy.act(o.map((v, i) => v * OBS_SIGN[i])).map((a, j) => a * FLIP_J[j]) });

class Servos {
  // STS3215-like: tau = kp (target - q) - kd qd, delayed command, torque-speed envelope
  constructor(s) { this.s = s; this.buf = []; }
  reset(q0) { this.buf = Array.from({ length: this.s.delay_steps + 1 }, () => q0.slice()); }
  torque(target, q, qd) {
    const s = this.s;
    this.buf.push(target.slice());
    if (this.buf.length > s.delay_steps + 1) this.buf.shift();
    const tgt = this.buf[0], tau = new Array(6);
    for (let j = 0; j < 6; j++) {
      const t = s.kp * (tgt[j] - q[j]) - s.kd * qd[j];
      const same = Math.sign(t) === Math.sign(qd[j]);
      const lim = same ? s.tau_max * clamp(1 - Math.abs(qd[j]) / s.w_max, 0, 1) : s.tau_max;
      tau[j] = clamp(t, -lim, lim);
    }
    return tau;
  }
}

export class CrawlSim {
  constructor(mujoco, files, cfg, policyParams) {
    this.mj = mujoco;
    this.cfg = cfg;
    const vfs = new mujoco.MjVFS();
    for (const [name, bytes] of Object.entries(files)) if (name !== 'model.xml') vfs.addBuffer(name, bytes);
    this.model = mujoco.MjModel.from_xml_string(files['model.xml'], vfs);
    vfs.delete();
    this.data = new mujoco.MjData(this.model);
    this.policy = new Policy(policyParams);
    this.mirror = mirrored(this.policy);
    this.servos = new Servos(cfg.servo);
    this.reset();
  }

  q() { const p = this.data.qpos; return this.cfg.qadr.map((a) => p[a]); }
  qd() { const v = this.data.qvel; return this.cfg.dadr.map((a) => v[a]); }
  R() { const b = this.cfg.sled_body * 9; return Array.from(this.data.xmat.slice(b, b + 9)); }
  yaw() { const R = this.R(); return Math.atan2(R[3], R[0]); }
  tilt() { return Math.acos(clamp(this.R()[8], -1, 1)); }
  pos() { return [this.data.qpos[0], this.data.qpos[1]]; }
  readQ() { const e = this.cfg.enc_res; return this.q().map((v) => Math.round(v / e) * e); }
  imu() {
    const R = this.R(), s = this.data.sensordata, a = this.cfg.gyro_adr;
    return { g: [-R[6], -R[7], -R[8]], w: [s[a], s[a + 1], s[a + 2]] };
  }

  physicsTick(goal) {
    const { mj, model, data } = this;
    for (let i = 0; i < this.cfg.substeps; i++) {
      const tau = this.servos.torque(goal, this.q(), this.qd());
      const ctrl = data.ctrl;
      for (let j = 0; j < 6; j++) ctrl[j] = tau[j];
      mj.mj_step(model, data);
    }
  }

  reset() {
    const { mj, model, data, cfg } = this;
    mj.mj_resetData(model, data);
    const qpos = data.qpos;
    qpos[2] = cfg.rest_height;
    cfg.qadr.forEach((a, j) => (qpos[a] = cfg.ready[j]));
    mj.mj_forward(model, data);
    this.servos.reset(cfg.ready.slice());
    for (let i = 0; i < 100; i++) {  // settle 0.2 s at the ready pose
      const tau = this.servos.torque(cfg.ready, this.q(), this.qd());
      for (let j = 0; j < 6; j++) data.ctrl[j] = tau[j];
      mj.mj_step(model, data);
    }
    this.state = 'parked'; this.goal = this.readQ(); this.steer = 0;
    this.yawHold = this.yawTarget = this.yaw();
    this.fallen = false; this.t = 0;
  }

  // one 50 Hz control tick. keys = [up, left, right]
  tick(keys) {
    const [up, left, right] = keys, cfg = this.cfg;
    const active = up || left || right;
    const q = this.readQ(), yaw = this.yaw();
    if (this.state === 'crawl' && !active) { this.state = 'parked'; this.goal = this.filt.slice(); }
    let goal;
    if (this.state === 'parked' && !active) {
      goal = this.goal;  // arm freezes where it is
    } else {
      if (this.state === 'parked') {  // restart the controller from the measured pose
        this.state = 'crawl'; this.first = true; this.steer = 0; this.yawHold = yaw;
        this.target = q.slice(); this.filt = q.slice(); this.lastA = [0, 0, 0, 0, 0, 0]; this.qPrev = q.slice();
      }
      const steer = (left ? 1 : 0) - (right ? 1 : 0);
      if (steer !== this.steer) {
        if (steer === 0) this.yawHold = wrap(yaw + this.steer * cfg.release_lead);
        this.steer = steer;
      }
      if (steer) {
        const lead = up ? Math.min(cfg.curve_lead, cfg.steer) : cfg.steer;  // curve vs spin
        this.yawTarget = wrap(yaw + steer * lead);
      } else this.yawTarget = this.yawHold;
      const { g, w } = this.imu(), e = wrap(yaw - this.yawTarget);
      const qd = this.first ? [0, 0, 0, 0, 0, 0] : q.map((v, j) => (v - this.qPrev[j]) / 0.02);
      this.qPrev = q.slice(); this.first = false;
      const obs = [...q, ...qd, ...this.filt, ...this.lastA, ...g, ...w, Math.sin(e), Math.cos(e)];
      const pol = cfg.mirror_right && steer < 0 ? this.mirror : this.policy;
      const a = Array.from(pol.act(obs), (v) => clamp(v, -1, 1));
      for (let j = 0; j < 6; j++) {  // absolute targets, low-pass + rate limit (crawl/env.py command)
        this.target[j] = clamp(cfg.ready[j] + a[j] * cfg.action_scale[j], cfg.q_lo[j], cfg.q_hi[j]);
        this.filt[j] += clamp(cfg.lpf_alpha * (this.target[j] - this.filt[j]), -cfg.max_delta, cfg.max_delta);
      }
      this.lastA = a;
      goal = this.filt.slice();
    }
    this.physicsTick(goal);
    this.t += 0.02;
    if (!this.fallen && this.tilt() > (35 * Math.PI) / 180) this.fallen = true;
  }
}
