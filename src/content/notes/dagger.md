---
title: "DAgger (Dataset Aggregation)"
date: 2026-11-29
summary: "Why behavior cloning suffers from compounding error, how DAgger fixes it, HG-DAgger on real robots, and what matters when logging interventions."
---

## Summary

Behavior cloning fails from compounding error. DAgger fixes it by labeling the states the policy actually visits. On real robots that means human interventions, so detecting failures and logging corrections cleanly become the main engineering work.

## The problem

Behavior cloning trains a robot to copy expert demos, but the demos only show perfect runs. Once the robot makes a small mistake, it ends up in a state it never saw in training. It reacts badly, drifts further, and the errors snowball. This is called **compounding error**, or **distribution shift**.

In the original paper (Ross et al., 2011), the worst-case error grows roughly with the square of the task length for behavior cloning, and roughly linearly with DAgger.

## The idea

Train on the states the robot actually reaches, not just the ones the expert reached:

1. Train a policy on the expert demos.
2. Run it and let it make its own mistakes.
3. Have the expert label what it should have done in those states.
4. Add those labels to the dataset, keeping the old data (the "aggregation").
5. Retrain and repeat.

Over the rounds, the policy learns how to recover from mistakes, not just how to do a perfect run.

## HG-DAgger: the variant real robots use

**HG-DAgger** (human-gated, Kelly et al., 2019). Labeling every frame after the fact is impractical on a robot. Instead, a human watches the robot, takes over by teleop when it goes wrong, and only those correction segments get added to the training data.

Newer methods like **RLIF** also treat the moment of intervention as a signal that the previous few seconds were bad, and some combine corrections with reinforcement learning on the robot's own experience.

## What matters in practice

- **What to log at each intervention:** start and end times, camera frames, robot state, operator actions, task ID, and which policy version failed.
- **Consistent intervention rules:** if operators step in at different moments, the correction data is noisy.
- **Upweighting corrections:** they're a small share of the data, so they need extra weight or the model barely learns from them.
- **Smooth handoff:** the switch from policy to teleop should be clean, or it creates bad data.
- **Failure data:** the segment just before an intervention can be labeled as failure and used to train a failure detector.
- **Reliability metric:** interventions per hour, or average time between interventions, tracked per policy version.
