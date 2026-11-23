# Movement expert and sensor-group experts (M05, M08)

**Purpose.** Per-label likelihood ratios from phone motion, location and audio (H3, H5).

Frozen 2026-11-14T04:57:23+00:00; code SHA-256 `eed7d63837c2c61c…`.

## Data and licences

| Dataset | Owner | Licence | Commercial use | Redistribution |
| --- | --- | --- | --- | --- |
| ExtraSensory Dataset | University of California San Diego (Vaizman, Ellis, Lanckriet) | [ExtraSensory-terms](http://extrasensory.ucsd.edu/) |  |  |

## Development results (validation data only)

| Item | Value |
| --- | --- |
| `validation.movement__FIX_walking.auprc_by_fold` | 0.4309, 0.4694, 0.4189, 0.5347, 0.5724 |
| `validation.movement__FIX_walking.mean` | 0.4852 |
| `validation.location__FIX_walking.auprc_by_fold` | 0.2273, 0.3235, 0.3057, 0.3902, 0.3577 |
| `validation.location__FIX_walking.mean` | 0.3209 |
| `validation.audio__FIX_walking.auprc_by_fold` | 0.232, 0.3069, 0.2788, 0.2651, 0.342 |
| `validation.audio__FIX_walking.mean` | 0.285 |
| `validation.joint_0.0__FIX_walking.auprc_by_fold` | 0.3937, 0.4919, 0.4482, 0.5749, 0.5683 |
| `validation.joint_0.0__FIX_walking.mean` | 0.4954 |
| `validation.joint_0.25__FIX_walking.auprc_by_fold` | 0.3694, 0.4489, 0.4022, 0.541, 0.5302 |
| `validation.joint_0.25__FIX_walking.mean` | 0.4583 |
| `validation.joint_0.5__FIX_walking.auprc_by_fold` | 0.2938, 0.3712, 0.3315, 0.4528, 0.45 |
| `validation.joint_0.5__FIX_walking.mean` | 0.3798 |
| `validation.fusion__FIX_walking.auprc_by_fold` | 0.3974, 0.494, 0.4453, 0.6104, 0.5469 |
| `validation.fusion__FIX_walking.mean` | 0.4988 |
| `validation.movement__FIX_running.auprc_by_fold` | 0.2843, 0.2115, 0.02393, 0.0275, 0.2815 |
| `validation.movement__FIX_running.mean` | 0.1658 |
| `validation.location__FIX_running.auprc_by_fold` | 0.005793, 0.04214, 0.01223, 0.003711, 0.01194 |
| `validation.location__FIX_running.mean` | 0.01516 |
| `validation.audio__FIX_running.auprc_by_fold` | 0.009174, 0.01454, 0.01592, 0.005656, 0.07501 |
| `validation.audio__FIX_running.mean` | 0.02406 |
| `validation.joint_0.0__FIX_running.auprc_by_fold` | 0.1391, 0.2103, 0.03464, 0.02428, 0.4005 |
| `validation.joint_0.0__FIX_running.mean` | 0.1618 |
| `validation.joint_0.25__FIX_running.auprc_by_fold` | 0.0376, 0.1592, 0.02368, 0.01173, 0.1916 |
| `validation.joint_0.25__FIX_running.mean` | 0.08477 |
| `validation.joint_0.5__FIX_running.auprc_by_fold` | 0.03425, 0.1101, 0.01538, 0.01877, 0.1562 |
| `validation.joint_0.5__FIX_running.mean` | 0.06695 |
| `validation.fusion__FIX_running.auprc_by_fold` | 0.2658, 0.213, 0.02541, 0.02692, 0.3486 |
| `validation.fusion__FIX_running.mean` | 0.176 |
| `validation.movement__SITTING.auprc_by_fold` | 0.6654, 0.6698, 0.5563, 0.6143, 0.6662 |
| `validation.movement__SITTING.mean` | 0.6344 |
| `validation.location__SITTING.auprc_by_fold` | 0.6225, 0.5737, 0.4406, 0.6298, 0.5652 |
| `validation.location__SITTING.mean` | 0.5664 |
| `validation.audio__SITTING.auprc_by_fold` | 0.6635, 0.6686, 0.6378, 0.6363, 0.6384 |
| `validation.audio__SITTING.mean` | 0.6489 |
| `validation.joint_0.0__SITTING.auprc_by_fold` | 0.7748, 0.7728, 0.6862, 0.74, 0.7583 |
| `validation.joint_0.0__SITTING.mean` | 0.7464 |
| `validation.joint_0.25__SITTING.auprc_by_fold` | 0.7396, 0.7391, 0.6506, 0.7075, 0.7229 |
| `validation.joint_0.25__SITTING.mean` | 0.712 |
| `validation.joint_0.5__SITTING.auprc_by_fold` | 0.6928, 0.685, 0.5825, 0.6577, 0.6771 |
| `validation.joint_0.5__SITTING.mean` | 0.659 |
| `validation.fusion__SITTING.auprc_by_fold` | 0.7573, 0.7578, 0.6843, 0.6948, 0.7441 |
| `validation.fusion__SITTING.mean` | 0.7277 |
| `validation.movement__OR_standing.auprc_by_fold` | 0.2223, 0.2675, 0.2491, 0.1502, 0.2062 |
| `validation.movement__OR_standing.mean` | 0.2191 |
| `validation.location__OR_standing.auprc_by_fold` | 0.1354, 0.1369, 0.1626, 0.1328, 0.1194 |
| `validation.location__OR_standing.mean` | 0.1374 |
| `validation.audio__OR_standing.auprc_by_fold` | 0.1999, 0.2154, 0.2096, 0.1731, 0.1684 |
| `validation.audio__OR_standing.mean` | 0.1933 |
| `validation.joint_0.0__OR_standing.auprc_by_fold` | 0.1953, 0.2892, 0.2814, 0.1729, 0.2211 |
| `validation.joint_0.0__OR_standing.mean` | 0.232 |
| `validation.joint_0.25__OR_standing.auprc_by_fold` | 0.2094, 0.2707, 0.2634, 0.1628, 0.2076 |
| `validation.joint_0.25__OR_standing.mean` | 0.2228 |
| `validation.joint_0.5__OR_standing.auprc_by_fold` | 0.192, 0.2419, 0.2332, 0.1521, 0.1884 |
| `validation.joint_0.5__OR_standing.mean` | 0.2015 |
| `validation.fusion__OR_standing.auprc_by_fold` | 0.2442, 0.306, 0.2822, 0.1716, 0.2175 |
| `validation.fusion__OR_standing.mean` | 0.2443 |
| `validation.movement__LYING_DOWN.auprc_by_fold` | 0.6254, 0.6538, 0.6154, 0.4713, 0.5937 |
| `validation.movement__LYING_DOWN.mean` | 0.5919 |
| `validation.location__LYING_DOWN.auprc_by_fold` | 0.5748, 0.5096, 0.4679, 0.4461, 0.4359 |
| `validation.location__LYING_DOWN.mean` | 0.4869 |
| `validation.audio__LYING_DOWN.auprc_by_fold` | 0.7718, 0.8507, 0.8337, 0.7386, 0.7401 |
| `validation.audio__LYING_DOWN.mean` | 0.7869 |
| `validation.joint_0.0__LYING_DOWN.auprc_by_fold` | 0.8141, 0.8385, 0.7889, 0.7942, 0.7955 |
| `validation.joint_0.0__LYING_DOWN.mean` | 0.8062 |
| `validation.joint_0.25__LYING_DOWN.auprc_by_fold` | 0.7798, 0.8143, 0.768, 0.7208, 0.7251 |
| `validation.joint_0.25__LYING_DOWN.mean` | 0.7616 |
| `validation.joint_0.5__LYING_DOWN.auprc_by_fold` | 0.7089, 0.7421, 0.7102, 0.6195, 0.6655 |
| `validation.joint_0.5__LYING_DOWN.mean` | 0.6892 |
| `validation.fusion__LYING_DOWN.auprc_by_fold` | 0.8264, 0.8726, 0.8253, 0.7558, 0.7419 |
| `validation.fusion__LYING_DOWN.mean` | 0.8044 |
| `validation.movement__BICYCLING.auprc_by_fold` | 0.6667, 0.6705, 0.55, 0.8145, 0.67 |
| `validation.movement__BICYCLING.mean` | 0.6743 |
| `validation.location__BICYCLING.auprc_by_fold` | 0.5795, 0.5878, 0.3411, 0.8114, 0.2929 |
| `validation.location__BICYCLING.mean` | 0.5225 |
| `validation.audio__BICYCLING.auprc_by_fold` | 0.4049, 0.4871, 0.1906, 0.2274, 0.3749 |
| `validation.audio__BICYCLING.mean` | 0.337 |
| `validation.joint_0.0__BICYCLING.auprc_by_fold` | 0.6994, 0.7277, 0.6059, 0.8753, 0.6727 |
| `validation.joint_0.0__BICYCLING.mean` | 0.7162 |
| `validation.joint_0.25__BICYCLING.auprc_by_fold` | 0.6609, 0.693, 0.5085, 0.836, 0.6143 |
| `validation.joint_0.25__BICYCLING.mean` | 0.6626 |
| `validation.joint_0.5__BICYCLING.auprc_by_fold` | 0.5428, 0.5749, 0.3759, 0.6782, 0.4944 |
| `validation.joint_0.5__BICYCLING.mean` | 0.5332 |
| `validation.fusion__BICYCLING.auprc_by_fold` | 0.7015, 0.7157, 0.6105, 0.8949, 0.6752 |
| `validation.fusion__BICYCLING.mean` | 0.7196 |
| `validation.movement__IN_A_CAR.auprc_by_fold` | 0.4571, 0.3042, 0.2089, 0.6459, 0.6302 |
| `validation.movement__IN_A_CAR.mean` | 0.4493 |
| `validation.location__IN_A_CAR.auprc_by_fold` | 0.484, 0.2796, 0.2258, 0.452, 0.4526 |
| `validation.location__IN_A_CAR.mean` | 0.3788 |
| `validation.audio__IN_A_CAR.auprc_by_fold` | 0.4279, 0.2479, 0.1629, 0.3412, 0.1702 |
| `validation.audio__IN_A_CAR.mean` | 0.27 |
| `validation.joint_0.0__IN_A_CAR.auprc_by_fold` | 0.4944, 0.3727, 0.2395, 0.6113, 0.3832 |
| `validation.joint_0.0__IN_A_CAR.mean` | 0.4202 |
| `validation.joint_0.25__IN_A_CAR.auprc_by_fold` | 0.5064, 0.2981, 0.2432, 0.6147, 0.5403 |
| `validation.joint_0.25__IN_A_CAR.mean` | 0.4405 |
| `validation.joint_0.5__IN_A_CAR.auprc_by_fold` | 0.4427, 0.2423, 0.2052, 0.4266, 0.4386 |
| `validation.joint_0.5__IN_A_CAR.mean` | 0.3511 |
| `validation.fusion__IN_A_CAR.auprc_by_fold` | 0.5611, 0.3661, 0.2616, 0.679, 0.6448 |
| `validation.fusion__IN_A_CAR.mean` | 0.5025 |
| `validation.movement__ON_A_BUS.auprc_by_fold` | 0.1596, 0.1647, 0.06085, 0.05608, 0.1287 |
| `validation.movement__ON_A_BUS.mean` | 0.114 |
| `validation.location__ON_A_BUS.auprc_by_fold` | 0.0758, 0.07227, 0.05099, 0.03486, 0.06312 |
| `validation.location__ON_A_BUS.mean` | 0.05941 |
| `validation.audio__ON_A_BUS.auprc_by_fold` | 0.1122, 0.2109, 0.1159, 0.07508, 0.0591 |
| `validation.audio__ON_A_BUS.mean` | 0.1146 |
| `validation.joint_0.0__ON_A_BUS.auprc_by_fold` | 0.1836, 0.3257, 0.119, 0.058, 0.2087 |
| `validation.joint_0.0__ON_A_BUS.mean` | 0.179 |
| `validation.joint_0.25__ON_A_BUS.auprc_by_fold` | 0.1466, 0.2676, 0.1062, 0.1198, 0.1487 |
| `validation.joint_0.25__ON_A_BUS.mean` | 0.1578 |
| `validation.joint_0.5__ON_A_BUS.auprc_by_fold` | 0.1109, 0.1636, 0.06084, 0.05528, 0.1122 |
| `validation.joint_0.5__ON_A_BUS.mean` | 0.1006 |
| `validation.fusion__ON_A_BUS.auprc_by_fold` | 0.183, 0.3133, 0.2366, 0.09127, 0.1723 |
| `validation.fusion__ON_A_BUS.mean` | 0.1993 |
| `validation.movement__OR_outside.auprc_by_fold` | 0.6608, 0.5435, 0.3012, 0.5893, 0.5622 |
| `validation.movement__OR_outside.mean` | 0.5314 |
| `validation.location__OR_outside.auprc_by_fold` | 0.3611, 0.3969, 0.2327, 0.356, 0.3027 |
| `validation.location__OR_outside.mean` | 0.3299 |
| `validation.audio__OR_outside.auprc_by_fold` | 0.6138, 0.4907, 0.3928, 0.5528, 0.3359 |
| `validation.audio__OR_outside.mean` | 0.4772 |
| `validation.joint_0.0__OR_outside.auprc_by_fold` | 0.6954, 0.6403, 0.496, 0.6839, 0.5099 |
| `validation.joint_0.0__OR_outside.mean` | 0.6051 |
| `validation.joint_0.25__OR_outside.auprc_by_fold` | 0.6639, 0.574, 0.4459, 0.633, 0.4807 |
| `validation.joint_0.25__OR_outside.mean` | 0.5595 |
| `validation.joint_0.5__OR_outside.auprc_by_fold` | 0.5918, 0.4823, 0.3418, 0.534, 0.4028 |
| `validation.joint_0.5__OR_outside.mean` | 0.4706 |
| `validation.fusion__OR_outside.auprc_by_fold` | 0.7578, 0.5988, 0.5229, 0.7035, 0.6165 |
| `validation.fusion__OR_outside.mean` | 0.6399 |
| `validation.movement__OR_indoors.auprc_by_fold` | 0.9784, 0.9798, 0.9866, 0.9925, 0.9909 |
| `validation.movement__OR_indoors.mean` | 0.9856 |
| `validation.location__OR_indoors.auprc_by_fold` | 0.9555, 0.9829, 0.9841, 0.9691, 0.9797 |
| `validation.location__OR_indoors.mean` | 0.9743 |
| `validation.audio__OR_indoors.auprc_by_fold` | 0.9872, 0.9945, 0.99, 0.9923, 0.9929 |
| `validation.audio__OR_indoors.mean` | 0.9914 |
| `validation.joint_0.0__OR_indoors.auprc_by_fold` | 0.9851, 0.9953, 0.9912, 0.9916, 0.9946 |
| `validation.joint_0.0__OR_indoors.mean` | 0.9915 |
| `validation.joint_0.25__OR_indoors.auprc_by_fold` | 0.9822, 0.9933, 0.9891, 0.9919, 0.9929 |
| `validation.joint_0.25__OR_indoors.mean` | 0.9899 |
| `validation.joint_0.5__OR_indoors.auprc_by_fold` | 0.9752, 0.9894, 0.9873, 0.9891, 0.9889 |
| `validation.joint_0.5__OR_indoors.mean` | 0.986 |
| `validation.fusion__OR_indoors.auprc_by_fold` | 0.9878, 0.995, 0.99, 0.9921, 0.9954 |
| `validation.fusion__OR_indoors.mean` | 0.9921 |
| `stacking.rule` | use learned weights if cross-fitted Cllr gain > 0.05 bits |
| `stacking.mean_cllr_gain_bits` | -0.006185 |
| `stacking.uses_learned_weights` | False |

## Test results

Not yet: the test split has not been opened (see the test opening log).
