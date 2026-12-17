---
title: "Drive an SO-101: Teaching a Robot Arm to Crawl with Pure RL"
date: 2026-12-17
summary: "An SO-101 arm bolted to a sled, with no wheels and no legs. It learned to drag itself across the floor with reinforcement learning in MuJoCo, and now you can drive it with your arrow keys, right in the browser."
fields: [software]
topics: [controls, ai-ml]
status: ongoing
stack: [MuJoCo, PPO, Python, ESP32]
---

<p class="play-cta"><a href="/play/so101-drive"><b>▶ Play it: drive the crawler in your browser</b></a><br /><span class="muted small">Arrow keys on a laptop, on-screen buttons on a phone. The real physics and the real policy, running live on your device.</span></p>

<figure>
  <video src="/assets/so101-crawler/13_v12_spin.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>The final policy turning on the spot. Every motion you see was learned, not scripted.</figcaption>
</figure>

<div class="stats">
  <div><span class="num">~31 cm/s</span><span class="label">crawl speed (sim)</span></div>
  <div><span class="num">~47°/s</span><span class="label">spin on the spot</span></div>
  <div><span class="num">6,662</span><span class="label">policy parameters</span></div>
</div>

## The idea

The SO-101 is a cheap 6-joint arm that's meant to sit on a desk and pick things up. I wanted to see if it could do something it was never designed for: move itself around.

The setup is dumb on purpose. The arm sits on a flat plastic sled with a few skids underneath. No wheels, no legs. The only way to go anywhere is to reach out, plant the gripper on the floor, and pull.

I didn't write the gait. I gave the arm a reward for moving forward and let reinforcement learning (PPO) figure out the rest in a MuJoCo simulation.

## Getting it to crawl at all

The first policies found every shortcut. One learned to fling the arm forward and fall over, which technically counts as moving forward, right up until it lands. The next one learned to do a single big pull and then just stop.

<figure>
  <video src="/assets/so101-crawler/3_v2_one_stroke.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>One big pull, then nothing. Technically forward.</figcaption>
</figure>

I tried four runs with different rewards, episode lengths and discount factors. None of them got past that single stroke. What actually fixed it was changing how the policy controls the arm. At first it output small *changes* to the joint targets. When I switched it to output the joint targets *directly* (around a ready pose, still smoothed), the same reward gave a real crawl within about a million steps.

<figure>
  <video src="/assets/so101-crawler/4_v5_absolute_works.mp4" controls playsinline muted loop preload="metadata"></video>
  <figcaption>Same reward, different action space: it crawls.</figcaption>
</figure>

The gait it found is not what I'd have designed. It's a fast little scoot, about 4 strokes a second, each one dragging the sled roughly 9 to 10 cm.

<figure>
  <img src="/assets/so101-crawler/training_curves.png" alt="Training speed over environment steps for every run. Runs using delta actions stay near zero; runs using absolute actions climb to about 30 cm/s within one million steps. Later runs are fine-tuned from earlier ones." loading="lazy" />
  <figcaption>Every training run. Delta actions stay stuck at the bottom; absolute actions take off almost immediately.</figcaption>
</figure>

## Making it survive the real world

A policy that only works in a perfect simulation is useless on a real robot. The first crawler fell apart as soon as I added a bit of sensor noise: it went from about 35 cm/s to under 5.

<div class="pair">
  <video src="/assets/so101-crawler/6_v5_noisy_sensors.mp4" controls playsinline muted loop preload="metadata"></video>
  <video src="/assets/so101-crawler/6_v9b_noisy_sensors.mp4" controls playsinline muted loop preload="metadata"></video>
</div>
<p class="small muted" style="text-align:center">Same sensor noise. Left: trained in a perfect sim. Right: fine-tuned with randomised physics.</p>

So I trained with domain randomisation: every episode gets different friction, sled weight, servo strength, delays and sensor noise. Training that way from scratch didn't learn anything. Starting from the working crawler and fine-tuning it under randomisation did.

I also modelled the servos properly (a delayed, torque-limited motor instead of a perfect one). Trained on a perfect motor, the policy used about 3× the power and didn't crawl on the realistic one at all.

## Steering, and then driving

Crawling straight is nice, but I wanted to *drive* it. So the policy also gets a target heading, and it's trained on targets anywhere within ±90°.

<figure>
  <img src="/assets/so101-crawler/steering_paths.png" alt="Top-down paths of 20-second crawls toward target headings from −29° to +29°. The paths follow the dashed target directions closely, both with nominal and randomised physics." loading="lazy" />
  <figcaption>Crawling toward target headings (an earlier policy trained on ±17°). The dashed lines are the targets.</figcaption>
</figure>

Then I mapped that to arrow keys:

- **↑** crawls straight and holds its heading.
- **↑ + ← / →** curves. The target heading stays 17° ahead of where it's pointing, so it keeps turning while you hold the key.
- **← / →** on its own spins it nearly on the spot, using the base joint to swing the arm wide.
- **Let go** and the arm freezes where it is.

One thing I noticed: it turned tighter to the left than to the right. The arm isn't perfectly symmetric, and the policy had picked a slightly lopsided style. My fix was to mirror it: right turns run the left-turn policy with the inputs and outputs flipped. Now both sides turn at the same rate.

## Try it

**[Drive it here →](/play/so101-drive)**

The page runs the same MuJoCo physics (compiled to WebAssembly) and the same trained network, live in your browser, 50 times a second. Nothing is pre-recorded. It's the exact model I'm putting on the real robot. I checked the browser version against the Python one: crawl and spin speeds come out within a couple of percent, and curve rates within about 10%.

## What's next

The real one: an SO-101 on a 3D-printed sled, with an ESP32 running the policy and a small Wi-Fi access point so I can drive it from my laptop with the same arrow keys. The firmware is built, and next I need to print the sled and measure the real servos.
