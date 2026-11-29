---
title: "Pick & Throw: Voice and Gesture Control for Two Robot Arms"
date: 2026-11-29
summary: "Two SO-101 arms you control by talking, pointing and holding out your hand: they find the object you mean, pick it up, hand it to you or throw it. Built in a weekend at the Hebbian Robotics RUA hackathon."
fields: [software, hardware]
topics: [computer-vision, controls, ai-ml]
status: done
course: RUA Hackathon
stack: [Hebbian RUA, Python]
links:
  github: https://github.com/jednhk/rua
---

<figure>
  <video src="/assets/rua_hack/demo.mp4" controls playsinline preload="metadata"></video>
  <figcaption>The demo: pointing by voice, picking in real time, an open-palm handover, and "throw me the box".</figcaption>
</figure>

<div class="stats">
  <div><span class="num">−80%</span><span class="label">LLM calls</span></div>
  <div><span class="num">2×</span><span class="label">speed & fps</span></div>
</div>

## The idea

The hackathon was built around [RUA](https://github.com/Hebbian-Robotics/rua), Hebbian Robotics' framework for robot-use agents: you prompt a language model, and it watches the arm's cameras and moves the arm. Each team got a calibrated SO-101 arm with a soft gripper and a USB wrist camera, and picked its own task.

Our idea was a physical companion that helps you do a task, or learn how to do it.

Remember being a kid when your dad was fixing the car? He's lying under it, calls out for you to hand him a ratchet, and you just stand there with no idea which one is which.

We've all been in some situation where we wished we had a friend or a teacher to show us step by step. So we built exactly that: a context-aware robot arm that can identify the parts in front of it, work out what you're doing, and hand you the right tool or object. As a bonus, it can even throw parts to you (in case you happen to be too far away. We thought of everything, haha).

Perhaps the most technically impressive part is that we built an interface for controlling multiple robot arms, so one agent can independently run two arms doing two different tasks at the same time. More on that below.

## How it works

<figure>
  <img src="/assets/rua_hack/system.jpg" alt="Hand-drawn system diagram. Events on the left (voice, finger pointing, waving or showing a palm, tinkering, emergency stop) go to a scene watcher and a 'team captain' orchestrator, which decides whether one arm can reach the object. Arm A and Arm B act, passing objects and sharing cameras, on top of the Hebbian RUA engine. The result is an object picked, passed, handed over or thrown, followed by a verify-and-report step." loading="lazy" />
  <figcaption>The whole system: an event comes in, an orchestrator decides which arm acts, the arms act, and the result is checked.</figcaption>
</figure>

You can interact with the arms in several ways:

- **Voice.** Spoken commands like "throw me the red box" go through a live voice model.
- **Pointing.** An overhead phone camera draws a ray out of your index finger, and a scene agent works out which object it lands on.
- **Waving.** Say hi, and the robot waves back.
- **Open palm.** Once the robot has picked something up, an open palm means "give it to me".
- **Stop.** Saying "stop" or hitting Esc cuts the arms directly, without going through any model.

An orchestrator keeps a shared memory of the desk and decides which arm acts. If one arm can't reach the object, the other one takes the job, or the first one picks it up and passes it across. It reliably chose the most suitable arm for the task at hand.

## Making it fast

The hardest part was speed. A vision model call takes seconds, and if every command waits for one, the robot feels slow and dumb. At first, RUA was calling the LLM as many as 17 times.

We could do better.

So I moved the model calls into the background. While you're saying hi and while the arm is idle, a scene agent looks through the overhead phone and the wrist camera and labels everything on the table: what each object is, how big it is, whether it's solid or hollow, what it looks like from the wrist, and where it sits. That way, when a command comes in, the arm already knows where to go, and there are no model calls inside the control loop at all. Latency dropped drastically.

From there it's classic control. The arm streams joint goals at 50 Hz and locks onto the object with a PD controller on the wrist camera image, so it keeps following if you move the object. Short objects get picked from the top, taller ones from the side, and the gripper closes until it stalls, which tells us it's holding something.

## Fun easter egg

While it waits, the arm "breathes": it bobs a few millimetres up and down on a slow cycle. It's a small thing, but it made the robot feel alive instead of frozen, and it had to be written carefully so it never added any delay to a command.

## What I took away

Funny enough, what people remembered most wasn't the picking. It was the small stuff: the arm breathing while it waited, turning to look at you when you waved, and reacting the second you finished talking. That only worked because we kept the slow part, the vision model, out of the way and let simple control code handle the moving.

Also, this was easily one of the most fun hackathons I've done. Very few hackathons hand you real robots to play with, and getting to spend a whole weekend making two arms do what we told them was a blast.
