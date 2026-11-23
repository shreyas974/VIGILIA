# Copyright 2019 The TensorFlow Authors All Rights Reserved.
#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
#     http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.
# ==============================================================================
# Modified for VIGILIA: see NOTICE.md (Keras 3 layer names; network built on log-mel patches).

"""Core model definition of YAMNet."""

import csv
from collections.abc import Callable
from pathlib import Path
from typing import Any

from tensorflow.keras import Model, layers

from vigilia.third_party.yamnet.params import Params

Layer = Callable[[Any], Any]


def _batch_norm(name: str, params: Params) -> Layer:
    def _bn_layer(layer_input: Any) -> Any:
        return layers.BatchNormalization(
            name=name,
            center=params.batchnorm_center,
            scale=params.batchnorm_scale,
            epsilon=params.batchnorm_epsilon,
        )(layer_input)

    return _bn_layer


def _conv(name: str, kernel: list[int], stride: int, filters: int, params: Params) -> Layer:
    def _conv_layer(layer_input: Any) -> Any:
        output = layers.Conv2D(
            name=f"{name}_conv",
            filters=filters,
            kernel_size=kernel,
            strides=stride,
            padding=params.conv_padding,
            use_bias=False,
            activation=None,
        )(layer_input)
        output = _batch_norm(f"{name}_conv_bn", params)(output)
        output = layers.ReLU(name=f"{name}_relu")(output)
        return output

    return _conv_layer


def _separable_conv(
    name: str, kernel: list[int], stride: int, filters: int, params: Params
) -> Layer:
    def _separable_conv_layer(layer_input: Any) -> Any:
        output = layers.DepthwiseConv2D(
            name=f"{name}_depthwise_conv",
            kernel_size=kernel,
            strides=stride,
            depth_multiplier=1,
            padding=params.conv_padding,
            use_bias=False,
            activation=None,
        )(layer_input)
        output = _batch_norm(f"{name}_depthwise_conv_bn", params)(output)
        output = layers.ReLU(name=f"{name}_depthwise_conv_relu")(output)
        output = layers.Conv2D(
            name=f"{name}_pointwise_conv",
            filters=filters,
            kernel_size=(1, 1),
            strides=1,
            padding=params.conv_padding,
            use_bias=False,
            activation=None,
        )(output)
        output = _batch_norm(f"{name}_pointwise_conv_bn", params)(output)
        output = layers.ReLU(name=f"{name}_pointwise_conv_relu")(output)
        return output

    return _separable_conv_layer


_YAMNET_LAYER_DEFS = [
    # (layer_function, kernel, stride, num_filters)
    (_conv, [3, 3], 2, 32),
    (_separable_conv, [3, 3], 1, 64),
    (_separable_conv, [3, 3], 2, 128),
    (_separable_conv, [3, 3], 1, 128),
    (_separable_conv, [3, 3], 2, 256),
    (_separable_conv, [3, 3], 1, 256),
    (_separable_conv, [3, 3], 2, 512),
    (_separable_conv, [3, 3], 1, 512),
    (_separable_conv, [3, 3], 1, 512),
    (_separable_conv, [3, 3], 1, 512),
    (_separable_conv, [3, 3], 1, 512),
    (_separable_conv, [3, 3], 1, 512),
    (_separable_conv, [3, 3], 2, 1024),
    (_separable_conv, [3, 3], 1, 1024),
]


def yamnet(features: Any, params: Params) -> tuple[Any, Any]:
    """Define the core YAMNet mode in Keras."""
    net = layers.Reshape((params.patch_frames, params.patch_bands, 1))(features)
    for i, (layer_fun, kernel, stride, filters) in enumerate(_YAMNET_LAYER_DEFS):
        net = layer_fun(f"layer{i + 1}", kernel, stride, filters, params)(net)
    embeddings = layers.GlobalAveragePooling2D()(net)
    logits = layers.Dense(units=params.num_classes, use_bias=True)(embeddings)
    predictions = layers.Activation(activation=params.classifier_activation)(logits)
    return predictions, embeddings


def yamnet_model(params: Params) -> Any:
    """YAMNet on a batch of log-mel patches: returns (class scores, embeddings) per patch."""
    patches = layers.Input(shape=(params.patch_frames, params.patch_bands), dtype="float32")
    predictions, embeddings = yamnet(patches, params)
    return Model(name="yamnet_patches", inputs=patches, outputs=[predictions, embeddings])


def class_names(class_map_csv: Path) -> list[str]:
    """Read the class name definition file and return a list of strings."""
    with open(class_map_csv) as csv_file:
        reader = csv.reader(csv_file)
        next(reader)  # Skip header
        return [display_name for (_, _, display_name) in reader]
