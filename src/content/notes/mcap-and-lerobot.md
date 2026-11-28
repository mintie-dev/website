---
title: "Robot data: MCAP & LeRobot"
date: 2026-11-27
summary: "Why per-frame datasets break for robots, MCAP as the log of record, LeRobot as the training format, and FiftyOne for looking at both."
---

From Voxel51's talk [*A Tour of Robotics Datasets: MCAP and LeRobot*](https://www.youtube.com/watch?v=RchQ5DkqWhU).

## Robotics vs computer vision data

Robotics runs the same vision tasks as standard computer vision (detection, segmentation, depth estimation, tracking), but its data is recorded and stored differently.

| | Standard computer vision | Robotics |
|---|---|---|
| Input | static images, video (JPEG, PNG, MP4) | multimodal sensor streams |
| Time | independent frames | every message timestamped, frames depend on the previous ones |
| Context | 2D pixels only | spatial + kinematic (joints, IMU, odometry) |
| Container | folder of loose files, no shared clock | one **MCAP** / rosbag file: LiDAR + IMU + cameras + odometry |

## Sensor rates

- Each sensor is recorded at its own rate, e.g. camera 15 Hz, LiDAR 10 Hz, IMU 200 Hz, joints 50 Hz, GPS on its own clock.
- The timestamps don't line up, so there is no natural "frame" that holds one reading from every sensor.

## Why per-frame samples don't work

Forcing async streams into "one row per frame" means picking a poison:

1. **Downsample to the slowest stream** (e.g. camera 10 Hz): keep IMU #1, #8, #15, drop the rest.
   → lose 13 IMU readings and 3 motor states per 3 frames; breaks causality and continuous physics.
2. **Upsample to the fastest stream** (e.g. IMU 100 Hz): repeat the last camera image and motor state on every row.
   → mostly duplicate data; file size grows with the number of streams.

→ **Fix:** the unit is the **episode**, not the frame. Keep the whole recording as one continuous file and stream the untouched multi-rate timeline into replay or training.

## MCAP

A container for timestamped message streams, by Foxglove. Default storage for ROS 2 bags since Iron.

- **Where the data comes from:** robot software is pub/sub (e.g. ROS). Each driver/node publishes onto a named **topic** (`/camera/image`, `/imu`) at whatever rate it runs. MCAP records those messages as they arrive, interleaved in the order they happened.
- **Log format, not a dataset format:** its job is to record what the robot was publishing, as fast as it arrives. It doesn't care about batches, shuffling, or a shared clock.
- **Lossless:** messages are stored byte-for-byte as published. Compression (zstd/lz4) is optional and lossless. Nothing is resampled or re-encoded.
- **Crash-safe:** data is written in chunks with an index at the end. If the recorder dies mid-write, the chunks already on disk can still be read.
- **Indexed:** the index lets you jump to a time or read only one topic without scanning the whole file.
- **Schema-agnostic:** each topic carries its own schema (ROS msg, Protobuf, JSON, FlatBuffers…).

```
MCAP file
├── header
├── schemas + channels   (topic name → message type)
├── chunk 1: [cam t=0.00][imu t=0.005][imu t=0.010][lidar t=0.01]...
├── chunk 2: ...
└── summary / index      (where each topic + time range lives)
```

## Log format vs training format

```
robot in the field ──→ MCAP (source of truth) ──→ converter ──→ training shards ──→ model training
```

| | MCAP (recording layer) | Training formats (LeRobot, RLDS, HDF5, Zarr) |
|---|---|---|
| Job | record real-time hardware streams | feed a GPU fast |
| Layout | raw multi-rate messages, appended in time order | fixed-shape tensor grids on one clock |
| Access | sequential | random (shuffled batches) |
| Data | immutable, lossless | resampled, often lossy video |

- **Tensor grid:** every sample has the same shape, e.g. `[batch, time, features]`, sampled at one fixed rate. GPUs need this to stack samples into batches; raw MCAP streams don't have it.
- **Converter:** resample everything onto one clock → cut into episodes → encode cameras as video.
- Keep the MCAP. It's the record you can re-convert from when you change the fps, add a sensor, or fix a bug in the converter.

## LeRobot format

Hugging Face's dataset format for robot learning (manipulation, humanoids).

- One clock (`fps`), episodes of seconds to minutes. Per frame:
  - `observation.images.*`: camera frames (stored as video)
  - `observation.state`: fixed-size vector, e.g. 29 joint values
  - `action`: fixed-size vector, e.g. 23 commands
  - `task`: one instruction for the whole episode, e.g. "set the table"
- **What survives:** cameras, robot state, action and task, on one shared frame grid.
- **What usually gets left out:** raw sensor timing, LiDAR, high-rate IMU, anything that isn't a video or a fixed-size vector.

### v3.0 folder layout

```
meta/                         the map
  info.json                   schema: fps, features, shapes, codecs
  tasks.parquet               task_index → instruction text
  episodes/.../file-000.parquet   where each episode starts and ends
  stats.json                  mean/std/min/max per feature (for normalization)
data/                         the numbers
  chunk-000/file-000.parquet  one row per frame: state, action, timestamp
videos/                       the pixels
  <camera>/chunk-000/file-000.mp4   AV1 or H.264
```

- **v2.1:** one file per episode per camera → millions of small files at scale.
- **v3.0:** many episodes packed into shared files. An episode is a **row in `meta/episodes`** pointing into them:
  - data: `file-003`, rows 81,200–82,411
  - wrist camera: `file-003`, 1353.2 s–1393.6 s
  - task: "hang keys on a hook"

### File types

- **JSON:** plain-text key/value. Small, human-readable config: what the dataset contains (`info.json`) and normalization numbers (`stats.json`).
- **Parquet:** Apache's columnar table format. Stores each column together, typed and compressed → small files, and you can read just `action` without touching the rest. Good for millions of rows of numbers.
- **MP4:** camera streams compressed as video. Far smaller than PNGs, but lossy.
- **Metadata:** data about the data: schema, fps, episode boundaries, task strings, stats. Lets a loader find episode 42 without opening every file.

## Voxel51 & FiftyOne

- **Voxel51:** company (Ann Arbor, MI) behind **FiftyOne**, an open-source tool to load, browse, query, label and evaluate visual datasets and model predictions. Paid version adds teams and cloud data.
- They've added MCAP and LeRobot support and repackaged public robotics datasets on Hugging Face.
- **One sample = one episode** (or one MCAP file). The sample holds queryable fields (`episode_index`, `task`, `length`, `fps`, `robot_type`) and a `media_reference` that points at the source. Video, Parquet and meta are fetched on demand.
- Opening an episode shows synced camera streams, state & action plots, statistics, and a 3D view of point clouds and boxes, scrubbable on one timeline.
- For LeRobot it shows cameras declared as video/image in `info.json` and features named `observation.state` / `action`. Language, depth video and point clouds stay in the source files.

## Example datasets

| Dataset | Domain | Sensors | Labels | Use |
|---|---|---|---|---|
| **CANOE** (U. Toronto) | canoe on lakes/rivers | radar, 128-beam LiDAR + IMU, stereo camera, sonar, motor inputs, GNSS | none | marine SLAM, sensor fusion |
| **SemanticSpray++** (Ulm) | highway driving on wet roads, spray from other cars | camera, LiDAR, radar | 2D boxes (camera), 3D boxes (LiDAR), semantic radar | detection in adverse conditions |
| **FoMo** (U. Laval) | boreal forest, same 6 routes over a year (snow > 1 m) | 2 LiDARs, FMCW radar, cameras, 2 IMUs, PPK GNSS ground truth | ground-truth poses | odometry/SLAM across seasons |
| **LeRobot datasets** (e.g. Unitree G1) | manipulation, humanoids | cameras + joint state | task text, actions | imitation / policy learning |

- The first three are **MCAP**: long, lossless, multi-rate logs for perception and mapping.
- LeRobot datasets are **episodes on one clock**: ready to train a policy, but the raw timing and extra sensors are gone.
