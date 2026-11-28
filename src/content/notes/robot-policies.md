---
title: "Training and running robot policies"
date: 2026-11-29
summary: "Policies and VLAs, training from scratch vs fine-tuning, training vs inference, PyTorch vs JAX vs TensorFlow, ROS 2 vs custom middleware, and GPU memory."
---

## Summary

A robot policy is a neural network that turns what the robot senses into motor commands. Most teams now adapt a large pretrained model to their robot instead of training one from zero. Once trained, the policy runs on the robot inside a fixed-rate control loop, usually connected to the hardware through messaging software such as ROS 2.

## Policies and VLAs

- **Policy:** a network mapping observations (camera images, joint angles) to actions (joint targets).
- **VLA (vision-language-action model):** a policy that also takes a text instruction. Built on a pretrained vision-language model. Examples: π0 and π0.5 (Physical Intelligence, open weights in openpi), OpenVLA, SmolVLA.
- **Foundation model:** one large model pretrained on many robots and tasks, meant to be adapted to new ones.
- **Action chunk:** the policy outputs the next ~0.5–1 s of actions at once, not one step at a time.
- **Embodiment:** the robot's physical body. A robot the model wasn't pretrained on needs more data to adapt.
- **Normalization stats:** the mean and range of each joint, used to scale inputs and outputs. Wrong stats can make training diverge.

## Training from scratch vs fine-tuning

- **From scratch:** start from random weights. Needs lots of data or a simulator, and gives a specialist for one task. e.g. a diffusion policy trained on a few hundred demos, or a walking policy trained with RL in simulation.
- **Fine-tuning:** start from a pretrained model and train briefly on your own data, with a lower learning rate, fewer steps and tens to hundreds of demos. Three levels:
  - **Full:** update all weights. Adapts the most, but can overfit or forget what the model knew.
  - **Partial:** freeze the vision and language parts, train only the action output.
  - **LoRA / adapters:** train small add-on weights and keep the original ones fixed. Cheapest.
- "Fine-tuning" also covers changing the training method: imitation first, then RL. Or simulation first, then real data.
- Fine-tuning makes sense when a pretrained model already covers most of the task and data is scarce, which is the case for most real robots.

## Training vs inference

- **Training:** changes the weights. Heavy compute, done now and then.
- **Inference:** runs the trained model with the weights fixed, to get actions. Runs continuously while the robot works.
- **Cloud vs on-robot inference:** in the cloud, the robot sends observations to a server and gets actions back. It needs no big GPU on the robot, but depends on network delay. On the robot (e.g. NVIDIA Jetson), it's fast and works offline, but the hardware is limited. Action chunks help hide network delay.

## PyTorch vs JAX vs TensorFlow

All three do the same things: arrays on the GPU, automatic gradients, layers and optimizers.

- **PyTorch:** objects that hold state, runs line by line, easiest to debug. Used by most robotics code (LeRobot, Isaac Lab).
- **JAX:** pure functions transformed by `grad`, `jit` and `vmap`. Fast but stricter. Used by openpi, MuJoCo MJX and Brax.
- **TensorFlow:** Keras layers with graph compilation. Mostly found in older code.
- Every training loop has the same steps: forward pass → loss → clear old gradients → backward pass → update weights.

## ROS 2 vs custom middleware

- **Control loop:** sensors → policy (~30–100 Hz) → joint targets → motor controller (~1 kHz) → motors.
- **ROS 2:** software that passes messages between programs on the robot, plus tools for drivers, visualization (RViz), recording (rosbag), navigation (Nav2) and arm planning (MoveIt). It doesn't decide what the robot does. A policy can run inside ROS 2 or without it.
- Training happens offline in PyTorch or JAX, usually with a simulator. The trained model is exported (ONNX, TorchScript, TensorRT) and run on the robot.
- Companies built around learned policies often replace ROS 2 with their own software, as Menlo does:
  - One end-to-end network needs fewer connected modules.
  - The 1 kHz motor loop needs predictable timing that ROS 2's default setup doesn't guarantee.
  - They want the same code in simulation and on the real robot.
- Other options: use the robot maker's SDK directly, lightweight messaging libraries (ZeroMQ, Zenoh, LCM), LeRobot, or a custom real-time core with ROS 2 around it for visualization and logging.

## GPU memory

- GPU memory (VRAM) usually limits what you can train, more than speed does.
- 8 GB fits small CNNs and transformers, RL in GPU simulators (MuJoCo MJX) and small VLAs (~450M parameters). 7B-parameter VLAs don't fit.
- Fine-tuning π0.5 with openpi needs ~22.5 GB with LoRA and ~70 GB for a full fine-tune.
- Mixed precision (bf16) roughly doubles what fits.

## Next for me

Write a PyTorch training loop by hand, then train behavior cloning and diffusion policies on a small simulated task.
