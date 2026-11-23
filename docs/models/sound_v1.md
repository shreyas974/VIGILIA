# Sound expert (M04)

**Purpose.** Frame and clip likelihood ratios for any of the 15 target sounds (H2, v1.1).

Frozen 2026-11-22T07:30:02+00:00; code SHA-256 `503e8a804fbdcae6…`.

## Data and licences

| Dataset | Owner | Licence | Commercial use | Redistribution |
| --- | --- | --- | --- | --- |
| FSD50K | Music Technology Group, Universitat Pompeu Fabra | [Per-clip-CC-plus-dataset-CC-BY-4.0](https://zenodo.org/records/4060432) | no | yes |
| YAMNet pretrained sound-event model | Google (TensorFlow Models repository) | [Apache-2.0](https://github.com/tensorflow/models/blob/master/LICENSE) | yes | yes |
| TAU Urban Acoustic Scenes 2020 Mobile, Development dataset | Tampere University | [Tampere-non-commercial](https://zenodo.org/records/3819968) | no |  |

## Development results (validation data only)

| Item | Value |
| --- | --- |
| `development.train_clips` | 36796 |
| `development.train_target_clips` | 1825 |
| `development.validation_clips` | 4170 |
| `development.validation_target_clips` | 306 |
| `development.validation.expert.auprc` | 0.7483 |
| `development.validation.expert.roc_auc` | 0.9457 |
| `development.validation.yamnet.auprc` | 0.599 |
| `development.validation.yamnet.roc_auc` | 0.9083 |
| `development.validation.loudness.auprc` | 0.1598 |
| `development.validation.loudness.roc_auc` | 0.6707 |
| `development.validation_cllr_after_fitting_on_it` | 0.4721 |
| `development.validation_min_cllr` | 0.406 |
| `operating_point.frame_llr_threshold` | 1.564 |
| `operating_point.target_false_alarms_per_hour` | 1 |
| `operating_point.validation_recordings` | 11712 |
| `operating_point.validation_hours` | 32.53 |
| `operating_point.validation_false_alarms_per_hour` | 0.9836 |
| `operating_point.curve` | {'threshold': -5.0074895859280435, 'false_alarms_per_hour': 608.9139344262295}, {'threshold': -4.250878269763559, 'false_alarms_per_hour': 549.6209016393443}, {'threshold': -3.429815990978022, 'false_alarms_per_hour': 432.6331967213115}, {'threshold': -2.331669169376707, 'false_alarms_per_hour': 237.94057377049182}, {'threshold': -1.1303406490505097, 'false_alarms_per_hour': 72.41803278688525}, {'threshold': -1.1146064881205633, 'false_alarms_per_hour': 71.09631147540983}, {'threshold': -1.1002038776730627, 'false_alarms_per_hour': 69.71311475409837}, {'threshold': -1.085482416874883, 'false_alarms_per_hour': 68.26844262295083} |

## Test results

Not yet: the test split has not been opened (see the test opening log).
