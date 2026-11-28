---
title: "Robot learning data pipelines"
date: 2026-11-29
summary: "How robot data gets from a recording to a training run: ingestion, quality checks, curation, data sources, storage, and getting data to the GPUs."
---

## Summary

Robot learning teams repeat one loop: collect demonstrations, process them, pick a training set, train, test on the robot, then collect more data where the robot failed. Most of the time in that loop goes into handling data, not training. This note covers the steps data goes through and the hardware that moves it to the GPUs. File formats (MCAP, LeRobot) are in [Robot data: MCAP & LeRobot](/notes/mcap-and-lerobot).

## The pipeline

```
collect → ingest → quality checks → catalog → curate → train → evaluate
```

- **Ingestion:** processing each raw recording once so it can be used. Convert formats, align all sensors to one clock, encode video, record metadata, run quality checks, add labels (task success, captions). Similar to ETL in data engineering. Cleaning is only one part of it.
- **Curation:** choosing the episodes for one training run, e.g. one task, successful runs only, no camera dropouts.
- **Manifest:** the output of curation. A file listing exactly which episodes (and which parts of them) a run uses. Made fresh for every experiment and saved, so the run can be reproduced.

## Data quality checks

- Common checks: camera blackouts, frozen or jerky joint readings, hands out of view, sensors out of sync, idle stretches.
- A check should record a number per episode (e.g. % of black frames), not pass/fail. The threshold is set later, during curation, so changing it doesn't mean rerunning the check.
- Each check gets a version, so results from old and new logic never mix.
- A folder of scripts is fine for one person and a few hundred episodes. With thousands of hours and several people, you also need: resuming after crashes, processing only new data, all results in one table, and a record of which checks ran on which data. HFlow (open source, Hebbian Robotics) does this: you write checks as normal Python functions and it handles the rest.

## OLAP vs OLTP databases

- **OLTP (transactional):** app databases that read or update one row at a time. Postgres, MySQL.
- **OLAP (analytical):** queries that scan millions of rows but only a few columns, e.g. average blackout % per task. DuckDB, BigQuery, ClickHouse.
- OLAP databases store data by column, so a query reads only the columns it needs. That's why choosing a training set from millions of episodes can be one fast SQL query instead of a script that opens every file.

## Where robot data comes from

- **Teleoperation:** a person drives the robot. Best quality (same robot, real actions), but slowest and most expensive.
- **Deployment data:** logs from robots doing real work, including moments when a human takes over. Takeovers show exactly where the policy fails.
- **Handheld grippers (UMI-style):** a person does the task with a camera-mounted gripper. Faster, and no robot needed.
- **Egocentric video:** footage from cameras worn on a person's head or chest, usually with hand tracking (e.g. Ego4D). Cheapest at scale. There are no robot joint readings, so the hand movement serves as the action label. Mostly used for pretraining.
- **Simulation and open datasets:** unlimited or free, but they differ from the real robot.

## Storing recordings for training

- **Video compression:** saving every frame as its own JPEG wastes space, because neighbouring frames are almost identical. Video codecs like H.264 store one full frame (a keyframe), then only the changes. Fewer keyframes give smaller files but make jumping to a random frame slower. The right spacing depends on whether training reads long clips or short random snippets.
- **Chunking:** files are read in chunks, and each chunk fetched from cloud storage is a separate round trip. Grouping streams that are read together (all cameras in one group, joints and actions in another) means fewer fetches per training sample.

## Getting data to the GPUs

- **I/O-bound:** training is slowed by waiting for data, not by computing. GPUs are the most expensive part, so idle GPUs waste the most money.
- **Local cache:** before training, copy the needed data onto the SSDs inside each GPU server. That's about 10× faster than reading from cloud storage.
- **NVLink vs InfiniBand:** NVLink connects GPUs inside one server (~1.8 TB/s per GPU on NVIDIA B200). InfiniBand connects servers (~50–100 GB/s per GPU), more than 10× slower. Splitting work only among GPUs in the same server avoids the slow link. Network speeds are often quoted in bits: 400 Gb/s ≈ 50 GB/s.

## Example: Dyna

Dyna wrote about scaling its training data from ~10k to ~1M hours. Each part that worked at small scale became the bottleneck in turn: first the storage format, then ingestion, then building the training list. Compressed video with grouped chunks made files ~68% smaller. Splitting ingestion into separate pipeline steps raised throughput ~31×. Moving curation to an analytical database cut each training-list build from ~48 hours to under a minute. Local SSD caches kept the GPUs busy ~98% of the time.
