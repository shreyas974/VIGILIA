// What the site uses from three.js. build.mjs turns this into vendor/three/three.js: one minified file
// without the unused parts, plus the plain JavaScript decoder for the compressed models.
export {
  AnimationMixer, BackSide, BufferAttribute, BufferGeometry, CubeCamera, CustomBlending, DataTexture,
  DepthTexture, DoubleSide, FrontSide, Group, HalfFloatType, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, LoopOnce, LoopRepeat, Matrix4, Mesh, NearestFilter, NoBlending, NoColorSpace,
  OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Ray,
  RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, SkinnedMesh, SphereGeometry, SRGBColorSpace, Texture,
  UnsignedByteType, UnsignedIntType, Vector2, Vector3, Vector4, WebGLCubeRenderTarget, WebGLRenderer,
  WebGLRenderTarget,
} from "three";
export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export { MeshoptDecoder } from "../node_modules/meshoptimizer/meshopt_decoder_reference.js";
