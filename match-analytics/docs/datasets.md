# Open datasets for padel analysis and player movement

Searched 30 December 2026. "Commercial" means training a model that is part of a paid product. Licences were read from search results and mirrors; each one must be confirmed on the official page before training. Mirrors sometimes show a different licence from the original.

Status:
- **Yes**: licence found that allows commercial use
- **No**: research or non-commercial only
- **Ask**: licence not found; ask the authors

## 1. Padel

| Dataset | What it has | Status |
|---|---|---|
| PadelTracker100 | About 100,000 frames from 2 pro finals: ball, court positions, body joints, 6 shot types. Videos not included | Yes, CC BY 4.0, credit required. In use |
| Decorte et al., CVPRW 2024 | 5 h 28 min of padel, fixed camera, hit labels, player-ball contact, audio | Ask |
| PADELVIC | Amateur match, several cameras, positions of 4 players, motion capture of one player | Ask |
| Roboflow padel-detection-5 | Padel boxes | Yes, CC BY 4.0 on the page |
| Roboflow specificview_padel_ball | Padel ball boxes | Yes, CC BY 4.0 on the page |
| Roboflow padel_ball, padel balls, padel-ball-detection, padel-tracking, padel-tracking-objects, padel-wpt-10videos, padel_court, padel-field-detection, padel players detection | Ball, players, court | Ask: licence not shown in results, check each page |
| Padel shot study (2,328 strokes, 13 shot types, wrist sensor) | Wearable sensor data | Ask |
| Mong017 padel stroke classification (GitHub) | 7 strokes, phone sensor data, CSV | Ask |

## 2. Ball and shots in other racket sports

| Dataset | What it has | Status |
|---|---|---|
| RacketVision | 1,672 clips, 435,179 frames: tennis, badminton, table tennis ball, racket pose, ball paths | Yes, MIT on the Hugging Face card; not confirmed in the paper |
| Roboflow pickleball sets (caleb-coc0y, ball-tracker-debug, pickle-ball) | Ball and player boxes, often outdoors | Yes, CC BY 4.0 on each page |
| TrackNet tennis | Broadcast match plus 16,118 frames from 9 courts | Ask |
| TrackNetV2 and V3 badminton | 26 broadcast videos, shuttle paths | Ask |
| TrackNetV4 amateur set | Mostly amateur games from online video | Ask |
| ShuttleSet | Badminton strokes, stroke-level records | Ask |
| Badminton Stroke Forecasting | 43,191 clips, 10 stroke types | Ask |
| Vid2Player tennis extension | 3,345 points from 28 matches | Ask |
| THETIS | 1,980 videos, 55 beginner and intermediate players, 12 tennis shots | Ask |
| Tennis serve set, 2024 US Open | Serves from broadcast | Ask |
| OpenTTGames | 12 table tennis matches at 120 fps: bounces, net hits, contacts | No, CC BY-NC-SA 4.0 |
| Extended OpenTTGames | Adds stroke types, posture, rally outcome | No, same licence |
| Tennis wrist-sensor stroke set (Scientific Data 2026) | Wearable sensor strokes | Ask |

## 3. Body joints, 2D

| Dataset | What it has | Status |
|---|---|---|
| COCO Keypoints | 17 joints on everyday photos | Yes for the labels, CC BY 4.0; each photo has its own Flickr licence, so keep only commercial-friendly photos |
| MPII Human Pose | Joints, many activities | Labels BSD; photos not cleared for commercial use |
| COCO-WholeBody | Body, hands, face, feet | No, research and non-commercial |
| CrowdPose | Joints in crowds | No, described as academic and non-commercial |
| OCHuman | Joints with heavy overlap | No, CC BY-NC 4.0 |
| Halpe FullBody | 136 whole-body points | Ask |
| AI Challenger | Joints | Ask |
| PoseTrack | Joints over time in video | Ask |
| ExLPose | 2,556 low-light and well-lit pairs with joints | Ask |

## 4. Body movement in 3D and in sport

| Dataset | What it has | Status |
|---|---|---|
| AIST++ | Dance motion, 3D joints, several cameras | Labels CC BY 4.0; the videos have their own terms of use |
| AthletePose3D | 12 athletic movements, about 1.3 million frames | Ask |
| SportsPose | 176,000+ 3D poses, 24 people, 5 sports | Ask |
| AthleticsPose | 23 athletes, real track and field | Ask |
| AMASS | Large motion-capture collection | No; training for commercial use is prohibited without a separate licence |
| Human3.6M | 3.6 million 3D poses, lab | No, academic only |
| Motion-X | Whole-body 3D motion | No, CC BY-NC-SA 4.0 |
| 3DPW | 3D poses outdoors | Ask |

## 5. Following players and knowing who is who

| Dataset | What it has | Status |
|---|---|---|
| SportsMOT | 240 videos, 150,000+ frames: basketball, volleyball, football | No, CC BY-NC 4.0, no redistribution |
| DanceTrack | Similar-looking people moving a lot | No; the original says non-commercial research only |
| TeamTrack | Team sports tracking, on Kaggle | Ask |
| SoccerNet tracking and re-identification | Football tracking, same player across views | Ask |
| Market-1501, MSMT17 | Re-identifying people across cameras | Ask |
| CrowdHuman | People in crowds | Ask |

## 6. Sports actions

| Dataset | What it has | Status |
|---|---|---|
| FineGym | 708 hours of gymnastics, fine action labels | Ask |
| MultiSports | 3,200 clips, basketball, football, volleyball, aerobics | Ask |
| Kinetics-700 | 700 actions from YouTube clips | Ask |

## 7. Harsh conditions

| Dataset | What it has | Status |
|---|---|---|
| ExDark | 7,363 low-light photos, people included | BSD-3 on the official site; the site asks commercial users to contact the author |
| NightOwls | 279,000 night frames, pedestrians | Ask |
| ACDC | 4,006 images in fog, night, rain, snow | Ask |
| BDD100K | Driving video in many conditions | No without a licence from UC Berkeley |
| DARK FACE | Low-light faces | No, CC BY-NC-ND 4.0 |

## 8. Court lines

| Dataset | What it has | Status |
|---|---|---|
| Roboflow tennis-court-keypoints | Court zones | Yes, CC BY 4.0 |
| Tennis court keypoints, 8,841 images, 14 points (arXiv 2025) | Court points | Ask |
| abdullahtarek tennis_analysis court set | Court points | Ask |

## What this means

1. Commercially usable data for player movement is scarce. Most 3D and whole-body motion sets are research only.
2. The usable base today: PadelTracker100, RacketVision, CC BY 4.0 Roboflow padel and pickleball sets, COCO Keypoints with commercial-friendly photos, AIST++ labels, ExDark after contacting the author.
3. Ready-made model weights trained on research-only data are a legal grey area for a paid product. A lawyer should check this together with the YOLO licence.
4. No public set covers Indian padel courts. That has to come from Levo, clubs and player uploads, with permission.
5. Worth asking first: Decorte, PADELVIC, TrackNetV4, ExLPose, AthletePose3D, SportsPose, Halpe, TeamTrack.

## Sources

- https://zenodo.org/records/17020011
- https://zenodo.org/records/14653706
- https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12926558/
- https://openaccess.thecvf.com/content/CVPR2024W/CVsports/papers/Decorte_Multi-Modal_Hit_Detection_and_Positional_Analysis_in_Padel_Competitions_CVPRW_2024_paper.pdf
- https://www.researchgate.net/publication/377568366_PADELVIC_Multicamera_videos_and_motion_capture_data_of_an_amateur_padel_match
- https://revista-padel.unex.es/index.php/padel/article/download/2406/2145/7793
- https://www.researchgate.net/publication/359511642_A_Comparative_Study_of_Machine_Learning_Algorithms_for_Padel_Tennis_Shot_Classification
- https://github.com/Mong017/Padel-Stroke-Classification-tramite-Machine-Learning
- https://universe.roboflow.com/padel-rbqpp/padel-detection-5
- https://universe.roboflow.com/padelballdataset/specificview_padel_ball
- https://universe.roboflow.com/padelballdataset/padel_ball/dataset/2
- https://universe.roboflow.com/tennisballs/padel-balls
- https://universe.roboflow.com/awecesar/padel-ball-detection-i1vvv
- https://universe.roboflow.com/kayenga-campos/padel-tracking-objects
- https://universe.roboflow.com/padelytixs-workspace/padel-tracking
- https://universe.roboflow.com/yolo-data-labeling/padel-wpt-10videos/dataset/2
- https://universe.roboflow.com/luffy-ivkp7/padel_court-k0xne
- https://universe.roboflow.com/moin-exnkz/padel-field-detection
- https://universe.roboflow.com/giuseppe-paolini-xj6ip/padel-players-detection-on-yolov4-tiny
- https://arxiv.org/html/2511.17045v3
- https://huggingface.co/datasets/linfeng302/RacketVision/commits/main/tennis/info/train.json
- https://universe.roboflow.com/caleb-coc0y/pickleball-pbcbd-awiso
- https://universe.roboflow.com/ball-tracking-vcxpr/ball-tracker-debug-5t5hd
- https://universe.roboflow.com/pickle-ball/pickle-ball-detection
- https://arxiv.org/pdf/1907.03698
- https://arxiv.org/pdf/2409.14543
- https://gitee.com/tslnihao/TrackNetV3
- https://hackmd.io/@TUIK/rJkRW54cU
- https://arxiv.org/abs/2306.04948
- https://arxiv.org/pdf/2206.01038
- https://www.emergentmind.com/topics/thetis-dataset
- https://www.nature.com/articles/s41597-026-09053-7
- https://arxiv.org/html/2512.19327v1
- https://arxiv.org/pdf/2004.09927
- https://huggingface.co/datasets/HuggingFaceM4/COCO/blob/main/README.md
- https://mpi-inf.mpg.de/departments/computer-vision-and-machine-learning/software-and-datasets/mpii-human-pose-dataset/download
- https://huggingface.co/datasets/Voxel51/MPII_Human_Pose_Dataset/blob/main/README.md?code=true
- https://www.github.com/jin-s13/COCO-WholeBody
- https://arxiv.org/pdf/2606.07053
- https://gitee.com/james9/Halpe-FullBody
- https://arxiv.org/pdf/1711.06475v1.pdf
- https://github.com/sohyun-l/ExLPose
- https://google.github.io/aistplusplus_dataset/download.html
- https://arxiv.org/html/2503.07499v2
- https://arxiv.org/abs/2304.01865v1
- https://arxiv.org/html/2507.12905v1
- https://amass.is.tue.mpg.de/license.html
- https://vision.imar.ro/human3.6m/eula.php
- https://motion-x-dataset.github.io/static/license/Motion-X License.pdf
- https://somof.stanford.edu/dataset
- https://github.com/MCG-NJU/SportsMOT
- https://huggingface.co/datasets/Voxel51/DanceTrack/blob/main/README.md
- https://gitee.com/lufeng666520/DanceTrack
- https://arxiv.org/abs/2404.13868
- https://arxiv.org/pdf/2204.06918v1
- https://www.microsoft.com/en-us/research/?p=351797
- https://ar5iv.labs.arxiv.org/html/1805.00123
- https://arxiv.org/abs/2004.06704
- https://arxiv.org/pdf/2105.07404v2.pdf
- https://arxiv.org/abs/1907.06987v2
- https://arxiv.org/pdf/1805.11227
- https://www.v7labs.com/open-datasets/nightowls
- https://arxiv.org/abs/2104.13395
- https://huggingface.co/datasets/dgural/bdd100k/blob/main/README.md?code=true
- https://arxiv.org/pdf/1904.04474
- https://universe.roboflow.com/sb-9qgz6/tennis-court-keypoints-ey2bo
- https://arxiv.org/pdf/2511.04126
- https://docsearch.algolia.com/mcp/docs/repo/abdullahtarek/tennis_analysis
