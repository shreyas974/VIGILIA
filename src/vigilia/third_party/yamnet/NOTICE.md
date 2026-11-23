# YAMNet (vendored)

Source: [tensorflow/models, research/audioset/yamnet](https://github.com/tensorflow/models/tree/master/research/audioset/yamnet),
Copyright 2019 The TensorFlow Authors, licensed under the Apache License 2.0 (copy in
[LICENSE](LICENSE)). The originals were downloaded on 14 November 2026 and are locked in
`configs/data_locks/yamnet.lock.json`:

| File | SHA-256 of the original |
| --- | --- |
| `yamnet.py` | `7ef3df32b7ecb782490b5a04d7581a23cfcf701dbf476bc4d03deefe22cdb040` |
| `features.py` | `e6cd53f81d072c7c43be4c7fff2b9dd0c5ccc7d64f2fbcfc85b44013d6d2ed5e` |
| `params.py` | `925bb1e62461016031f98aea09aeac28975dd516f5747513767de5d1b06b6145` |

The originals were read in full before use. They define the network, the log-mel features and the
settings; they make no network calls, write no files and start no processes.

## Changes made here

1. Keras 3 (bundled with TensorFlow 2.21) instead of the `tf_keras` package, which would have
   pulled in a second TensorFlow distribution.
2. The network is built on a batch of log-mel patches (`yamnet_model`) instead of on a waveform,
   because Keras 3 does not allow TensorFlow signal operations on symbolic tensors. Features are
   computed eagerly by `features.py` with the original code.
3. Layer names use `_` where the original used `/`, which Keras 3 does not allow in names. The
   weights are loaded by layer order, so names do not affect them.
4. The TensorFlow Lite STFT path (`tflite_compatible`) was removed; VIGILIA does not use it.
5. Type hints and docstrings were added. The arithmetic is unchanged.

The weights (`yamnet.h5`) and class map (`yamnet_class_map.csv`) are data, read from the data root.
