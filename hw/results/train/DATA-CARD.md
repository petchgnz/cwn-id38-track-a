# DATA-CARD · SiteGate (Problem 7 · Track A)

- tag: `hw-38a-6aagwb` · nonce: `6aagwb3d9ukn` · seed: `2880341677` · generated: 2026-12-21T21:24:48.651Z
- source: Roboflow Universe `roboflow-universe-projects/construction-site-safety` version 28 (YOLO format) · license CC BY 4.0
- split: train = whole Training Set · val = whole Validation Set · Test Set (82 images) **not used** (deleted after download, never read) · split is fixed by the problem, so SEED is not needed to draw it
- id = image file stem · sha256 = sha256 of image bytes · train ∩ val by sha256 = 0 images
- classes: 10 (from `data.yaml`, copied to `data.yaml` next to this file) · answer classes by name: P=`Person` (id 5), NH=`NO-Hardhat` (id 2), NM=`NO-Mask` (id 3), NV=`NO-Safety Vest` (id 4)

## Totals

| split | images | images without boxes | boxes (all classes) | images with NO-Hardhat ≥ 1 (positives) |
|---|---:|---:|---:|---:|
| train | 2605 | 6 | 36895 | 1380 |
| val | 114 | 10 | 697 | 37 |
| **total** | **2719** | | | |

## Per class

| id | class | train boxes | train images with class | val boxes | val images with class |
|---:|---|---:|---:|---:|---:|
| 0 | `Hardhat` | 3145 | 1314 | 79 | 42 |
| 1 | `Mask` | 1651 | 1096 | 21 | 19 |
| 2 | `NO-Hardhat` ★ | 2317 | 1380 | 69 | 37 |
| 3 | `NO-Mask` ★ | 3097 | 1531 | 74 | 44 |
| 4 | `NO-Safety Vest` ★ | 3962 | 1864 | 106 | 56 |
| 5 | `Person` ★ | 9532 | 2526 | 166 | 84 |
| 6 | `Safety Cone` | 3366 | 631 | 44 | 13 |
| 7 | `Safety Vest` | 3033 | 1319 | 41 | 28 |
| 8 | `machinery` | 5247 | 2101 | 55 | 26 |
| 9 | `vehicle` | 1545 | 744 | 42 | 16 |

★ = class used by the problem's `answer` (P · NH · NM · NV).

## Status distribution of the ground truth (R1–R4 + G7)

| split | OK | WARN | ALERT | INVALID |
|---|---:|---:|---:|---:|
| train | 240 | 425 | 1832 | 108 |
| val | 13 | 14 | 56 | 31 |

## Notes

- Training images are Roboflow mosaics (several photos stitched together); validation images are single photos, so validation is closer to the gate photos of the hidden set.
- Validation has only **37** NO-Hardhat-positive images (of 114): one missed positive changes `recall_no_hardhat` by 0.027, so validation F1 differences of a few hundredths are within noise and are only a rough guide to the hidden set.
