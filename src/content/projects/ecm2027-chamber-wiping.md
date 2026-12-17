---
title: "Long-Horizon Dexterous Manipulation: Servicing a Semiconductor Chamber in Sim"
date: 2026-12-17
summary: "A two-armed GalBot has to service a semiconductor chamber on its own: open the lid, swap the old disk for a new one, and clean all five inside faces with a sponge. I was on the data team. This is the timeline of how we went from ambitious wiping demos back to simple ones, and then made them fast."
fields: [software]
topics: [ai-ml, motion-planning, controls]
status: ongoing
draft: false
stack: [Isaac Sim, Isaac Lab, Python]
---

<!-- TODO before publishing:
  - compress the two right-wall videos (46 MB, 26 MB)
  - fill in the S2 / final result
-->

<figure>
  <video src="/assets/ecm2027/fast_59.7s.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>A full episode in 59.7 s of sim time, all 13 points.</figcaption>
</figure>

<div class="stats">
  <div><span class="num">13/13</span><span class="label">points per episode</span></div>
  <div><span class="num">~86 s</span><span class="label">team's policy now</span></div>
  <div><span class="num">59.7 s</span><span class="label">my fastest demo</span></div>
</div>

<nav class="timeline" aria-label="Project timeline">
  <a href="#week-1-picking-a-route-811-dec"><span class="when">8–11 Dec</span><span class="what">Picking a route</span><span class="out">IL or PCP?</span></a>
  <a href="#weekend-nine-squares-per-wall-1213-dec"><span class="when">12–13 Dec</span><span class="what">Nine squares per wall</span><span class="out">0 usable clips</span></a>
  <a href="#back-to-the-simple-wipe-1416-dec"><span class="when">14–16 Dec</span><span class="what">Back to the simple wipe</span><span class="out">327 s → 85 s</span></a>
  <a href="#the-y-wall-17-dec"><span class="when">17 Dec</span><span class="what">The Y+ wall</span><span class="out">76/76 at 13/13</span></a>
  <a href="#making-it-faster-17-dec-now" class="now"><span class="when">17 Dec, now</span><span class="what">Making it faster</span><span class="out">59.7 s</span></a>
</nav>

## The challenge

The [Singapore Embodied AI Challenge for Manufacturing](https://nrp.gov.sg/SGEAIchallenge/challenge/) (ECM 2027, at RoboSG! 2027) is about robots doing maintenance in semiconductor manufacturing. The simulation phase runs from October to December 2026. A GalBot G1, a mobile robot with two arms, stands in front of a process chamber and has to service it on its own:

1. lift the lid and keep it open,
2. take the old part out and pack it into a box,
3. pick up a sponge and **wipe the four walls and the floor** of the chamber,
4. put a new part in,
5. close the lid.

That's 13 points per episode, over 20 episodes with random start positions. The policy only gets to see the cameras and the robot's own joints, and everything runs in Isaac Sim. If two teams tie, the one that uses less sim time wins. Only six teams go through to the real-robot finals.

We are a team of five. One person trains the policy, and the other four of us are the data team: we make and label the demonstrations it learns from. I was mostly on wiping, since that's where everyone was losing points.

## Week 1: picking a route (8–11 Dec)

We had two options. One was **imitation learning**: train a neural network on the provided human demos, which were teleoperated in the same sim. The other was **[Pixel Code Policy](https://jianghanxiao.github.io/pixel-code-policy/)** (PCP): a coding agent studies about 50 demos and writes a plain Python program as the policy, using classic computer vision. There are no weights and no training, and it runs in milliseconds on a CPU.

Our team tried both in parallel. Either way, the policy can only be as good as the demos, so our job stayed the same: more demos and better demos.

When we looked closely at the human demos, the wiping was bad. Most operators dab the sponge on a small patch of each wall for a moment and move on. Then, on 10 Dec, an admin said on Discord that a real "wiping motion" would be required, "both simulation and the finals". The scorer only needs 0.5 s of contact per face, but nobody knew what the new rule would be. So we decided to generate wiping demos ourselves.

## Weekend: nine squares per wall (12–13 Dec)

The plan was a scripted expert. It reads the true sponge and chamber positions from the simulator (fine for *making* training data, since the policy never sees them) and wipes every face properly.

**Attempt 1: copy the human, but better.** Replay a human demo up to the sponge pickup, move the sponge somewhere random, then let the expert pick it up and replay the human's wiping path. The first clip with all five faces credited came on run 11. But over three pilot batches **not a single clip** was clean enough to keep. The sponge slid out of the fingers when pushed into a wall, contacts were 0.3–0.5 s instead of 0.5, and replays drifted apart. Also, by now copying the human wipe was defeating the purpose: they only touched each wall briefly.

**Attempt 2: wipe the whole face.** Split each wall into a 3 × 3 grid (the floor into 8 squares), and slide the sponge through every square centre in one S-shaped stroke without lifting off.

<figure>
  <video src="/assets/ecm2027/right_wall_9_squares.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>Probing the right wall: all 9 squares touched (3× speed).</figcaption>
</figure>

Most of the weekend went into probes, finding out what the arm could actually reach:

- **Pointing the gripper at the wall doesn't work.** The first two probes tried to press the sponge flat on the wall with the gripper horizontal. The arm can't fold back that far, so the sponge jammed on the rim and fell out. When I went back through all 11 human demos, nobody does this. They point the gripper down, tilted 25–60° toward the wall, and the sponge pivots in the pinch until it lies flat. Copying that (a 30° tilt) worked.
- **Far squares need a lean.** The back third of the right wall was 8–10 cm out of reach. Moving the base didn't help, because the chamber is in the way. Leaning the gripper along the wall, away from the robot, gave the last 10 cm. With that, all 9 squares were reached, within 2 mm of the modelled wall depth.
- **The wall nearest the robot is the hardest.** The arm would have to point back at itself. Each wall has to be wiped from the far side, so the plan became three base spots around the chamber.
- **The sponge swivels in the grip.** It keeps its position in the hand but turns about the finger axis, so contact came 2 cm deeper than computed. Planning had to use the commanded pose, not the measured one.

Then the actual wiping clips: the sponge slid across two squares in continuous contact, then got levered out while the wrist turned against the wall. With a back-off before each turn, the next clip wiped the whole top row in one stroke, then lost the sponge too.

<figure>
  <video src="/assets/ecm2027/right_wall_wipe.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>The furthest a full-face wipe got: the top row in one stroke, then the sponge slips (2× speed).</figcaption>
</figure>

I stopped on Sunday night with one wall reachable and the rest still in probing.

## Back to the simple wipe (14–16 Dec)

On 16 Dec the organisers confirmed that **the scoring won't change**: 0.5 s of contact per face, no coverage. The whole 3 × 3 plan was no longer needed.

Meanwhile, another part of our team had gone the other way. Their generator takes **one** clean human episode and replays it from random starts, holding the sponge on each wall for 1 s instead of scrubbing. It finished an episode in about 84 s, with about 9 in 10 attempts passing.

That changed what mattered. Plenty of teams were already at 100%, so **speed** was the deciding factor. Our PCP at the time scored 75% and took a median of 327 s per episode, and more than half of that was wiping. Built from the generator's demos instead, it went to **~85 s and 22 of 26 episodes at 13/13**.

## The Y+ wall (17 Dec)

The failures were almost all on one wall: Y+, the back wall. In about 8% of runs the sponge ended up a few millimetres short or about a centimetre too high, and never got its 0.5 s. The generator had the same problem: some Y+ holds lasted only 0.6–0.7 s and were thrown away, so PCP never saw a good Y+ for those starts.

So I went through 46 generator runs. The weak ones all had the sponge picked up at an angle of 30–60°. The cause turned out to be one line in the scorer: a face only counts while the sponge centre is **below the rim**, 117 mm above the floor. When the sponge is picked up at those angles, it sits 12–16 mm higher in the hand. On Y+ a fingertip then lands on top of the rim, the sponge hangs at exactly 117 mm, and the contact timer keeps restarting.

<figure>
  <img src="/assets/ecm2027/yplus_before.png" alt="Sponge height during the Y+ hold for good and failing runs. Good runs sit at 91–100 mm, failing runs at 112–117 mm, right at the rim limit." loading="lazy" />
  <figcaption>Sponge height at the Y+ wall. Good runs sit well under the 117 mm limit; failing runs ride right on it.</figcaption>
</figure>

**The fix:** measure how high the sponge sits in the hand on the way to the wall, and if it's more than 6 mm too high, back off, lower the hand, then press in. It took three rounds:

1. Lowering the hand at the wall: the fingertip was already on the rim, so it couldn't go down. 1 of 3 hard starts passed.
2. Backing off 15 mm and lowering early fixed the height, but a correction during the hold lifted it again. 1 of 3.
3. Without that correction: **3 of 3**. Y+ held for 1.3–2.2 s, where it used to be 0.6 s.

On the 10 hardest starts, 10 of 10 episodes got all 13 points with the fix. Without it, the same starts lost the Y+ point completely in 2 runs. I sent the team 7 demos and the code. Our PCP is now at **76 of 76 episodes at 13/13, ~86 s**.

## Making it faster (17 Dec, now)

Our team has brought the generator's demos down to 74–78 s. I wanted to see how far down they could go, so I broke one episode down by stage:

| Stage | Time (s) |
|---|---|
| Approach, open lid | 8.7 |
| Take out and pack old part | 7.6 |
| Pick up sponge | 4.8 |
| **Wipe 5 faces** | **42.8** |
| Install new part, close lid | 19.6 |

The human operator moves the hand at only about 0.1–0.3 m/s. So I wrote a step that resamples the finished plan faster, but keeps the delicate parts at normal speed: grasps and releases, the 1 s wall holds, part placements.

- **Everything at 1.5–3×:** the lid never opened. At 1.5× the left arm lagged 15 cm behind its target and missed the lid edge.
- **Lid at normal speed, the rest at 2×:** 13/13 in 65.9 s.
- **Lid opening and closing at normal speed, the rest at 3×:** 13/13 in **59.7 s**. Going to 4× only saved another 2 s.

On 10 random starts, 6 passed. The 3 lid failures were starts where the robot begins far from the human's path: at 3× the base can't drive back onto it before the lid move. Next, I'm testing with the first few seconds at normal speed too (about 62 s).

<!-- TODO: add thi_tempo05 results -->

## Where it stands

<!-- TODO: update after S2 (due 23 Dec) and the final (30 Dec) -->

The main submission is due 23 December. Every episode now gets all 13 points, so the race is on sim time.

## What I took away

**Pin down the rules before building for them.** The weekend on full-face wiping came from a rule that was announced, never defined, and then dropped. A day of asking and waiting would have saved two days of building.

**Look at what the humans actually do.** I tried to command a pose the arm could barely reach, while all 11 human demos showed a better one. They were bad at wiping, but they already knew how to hold the sponge.

**The bug is often in the scoring, not the robot.** The Y+ failures looked like positioning noise. They were really a hard height limit that a few millimetres of grip offset pushed us over.

**Simple and fast beats thorough.** One clean human episode, replayed and held for a second per wall, beat everything I scripted. Then the question became how fast we could do it, not how well.

I used Claude to write most of the code (the wiping expert, the Y+ fix and the speed-up), and to run and analyse the experiments on the lab's GPU server.
