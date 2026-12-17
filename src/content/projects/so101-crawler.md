---
title: "Drive an SO-101: Teaching a Robot Arm to Crawl with Pure RL"
date: 2026-12-17
summary: "An SO-101 arm bolted to a sled, with no wheels and no legs. It learned to drag itself across the floor with reinforcement learning in MuJoCo, and now you can drive it with your arrow keys, right in the browser."
fields: [software]
topics: [controls, ai-ml]
status: ongoing
stack: [MuJoCo, PPO, Python, ESP32]
play: /play/so101-drive
---

Introducing the first drivable SO-101 arm (as far as I know). I searched for an open-source policy that makes an SO-101 crawl and couldn't find one, so I trained my own.

<div class="sim-embed" data-src="/play/so101-drive?embed">
  <button class="sim-start" aria-label="Start the live sim"><img src="/assets/so101-crawler/sim_preview.jpg" alt="The SO-101 crawler in the browser sim, with a green trail behind it and three arrow buttons." /><span class="sim-play">▶ Click to drive</span></button>
  <a class="sim-full" href="/play/so101-drive">full screen ↗</a>
</div>
<p class="small muted" style="text-align:center">Runs on real physics, with a policy trained by pure RL.</p>

<div class="stats">
  <div><span class="num">~31 cm/s</span><span class="label">crawl speed (sim)</span></div>
  <div><span class="num">~47°/s</span><span class="label">spin on the spot</span></div>
  <div><span class="num">6,662</span><span class="label">policy parameters</span></div>
</div>

## The idea

The SO-101 is a cheap 6-joint arm that's meant to sit on a desk and pick things up. I wanted to see if it could do something it was never designed for: move itself around.

A worm crawls by shifting where it grips: it moves its front while the back holds, then moves its back while the front holds. That's very hard to copy with one arm. What works better is to reach forward, plant the gripper on the floor as the anchor, and pull the body towards it, over and over. For that, the arm has to reach out without tipping over, so I gave it a flat plastic sled with the battery at the back as a counterweight.

This is pure reinforcement learning: I gave the arm a reward for moving forward and trained it with PPO in a MuJoCo simulation.

## Getting it to crawl

One of the early problems was the policy finding shortcuts in my reward. First, it learned to fling the arm forward and fall over, which technically moved it forward the fastest. Next, it learned to do one big pull and then just stop.

<figure>
  <video src="/assets/so101-crawler/exploit2_one_stroke.mp4" controls playsinline muted loop preload="metadata"></video>
</figure>

I tried four runs with different rewards, episode lengths and discount factors. None of them got past that single stroke.

The fix was changing what the policy controls. At first, every 20 ms it output a small *change* to each joint's target angle. Random exploration then just jitters the arm in place: the nudges mostly cancel out, so it almost never stumbles into a full reach-plant-pull motion to learn from. So I switched it to output the joint targets *directly*, as an offset from a ready pose (still smoothed). Now a single action can put the arm anywhere in its range. Same reward, new action space, and it crawled within about a million steps. That was the first working policy.

<figure>
  <video src="/assets/so101-crawler/first_crawl.mp4" controls playsinline muted loop preload="metadata"></video>
</figure>

The gait isn't what I had in mind at first, but it works: a rapid scoot with small strides, about 4 a second, like a baby scooting on its bottom.

## Introducing noise

Now that I had a first prototype, I wanted to add noise and perturbations so the policy could survive outside a perfect simulation, which should help close the sim-to-real gap. The first crawler fell apart as soon as I added a bit of sensor noise: it went from about 35 cm/s to under 5.

<div class="pair">
  <video src="/assets/so101-crawler/noise_no_dr.mp4" controls playsinline muted loop preload="metadata"></video>
  <video src="/assets/so101-crawler/noise_dr.mp4" controls playsinline muted loop preload="metadata"></video>
</div>

So I introduced domain randomisation: every episode varies the friction, sled weight, servo strength, delays and sensor noise. These are the things most likely to differ on the real robot, since the SO-101's servos aren't the most accurate or consistent.

I also modelled the servos more realistically: a delayed, torque-limited motor instead of a perfect one.

## Steering and turning

Crawling straight is nice, but what about driving it? I wanted it to turn on the spot, and to curve left and right while crawling forward. So the policy also gets a target heading, and it's trained on targets anywhere within ±90°.

<figure>
  <img src="/assets/so101-crawler/heading.png" alt="Top-down paths of 15-second crawls toward commanded headings from −90° to +90°. Each path closely follows its dashed commanded direction; at ±90° the robot first turns on the spot, then crawls sideways from the start." loading="lazy" />
  <figcaption><b>Figure 1.</b> Commanded vs. actual heading. Each solid line is one 15 s crawl (4 per heading); dashed lines show the commanded direction.</figcaption>
</figure>

Then I programmed it to be driven with your arrow keys:

- **↑** crawl straight
- **↑ + ← / →** curve
- **← / →** turn on the spot

<figure>
  <video src="/assets/so101-crawler/drive.mp4" controls playsinline muted loop preload="metadata"></video>
</figure>

### A problem I ran into

When turning, the turn rate was different between left and right, which was unexpected. It turned out the policy had learned to crawl straight with its base and wrist turned (base about +7°, wrist about −34°).

Why that angle? I first assumed it was simply the most robust pose, but the tests say otherwise. Nothing in the reward cares whether the arm is centred, so a small lean costs nothing, and every training stage started from the one before it. The first policy that could steer held its wrist almost straight (+2°). After domain randomisation it was at −12°, after the switch to the new sled −22°, and after training for ±90° turns −34°. Each stage inherited the previous gait and drifted a little further.

By then, the rest of the gait was tuned around the lean. If I force the wrist straight, it crawls just as fast but drifts sideways two to five times more. If I mirror it to +34°, it's almost half as fast. So the angle isn't a better way to crawl. It's a habit the policy grew into, then built everything else around.

I tried retraining it with a penalty for leaning while crawling straight. The base centred easily, but the wrist barely moved (−34° to −30°), and the new policy drifted more and could hardly curve. So I kept the original, and fixed the turning instead: right turns run the left-turn policy mirrored, with its inputs and outputs flipped. Now both sides turn at the same rate.

## Try it

<div class="sim-embed" data-src="/play/so101-drive?embed">
  <button class="sim-start" aria-label="Start the live sim"><img src="/assets/so101-crawler/sim_preview.jpg" alt="The SO-101 crawler in the browser sim." loading="lazy" /><span class="sim-play">▶ Click to drive</span></button>
  <a class="sim-full" href="/play/so101-drive">full screen ↗</a>
</div>

The simulation runs on MuJoCo physics with my trained network. Nothing is scripted: the movement isn't pre-programmed or pre-recorded. It's the exact model I trained.

## What's next

Next I'll put this on the real arm: print the sled and run the policy on an ESP32 or a Raspberry Pi Zero.

<script src="/play/sim-embed.js" defer></script>
<script src="/play/zoombox.js" defer></script>
