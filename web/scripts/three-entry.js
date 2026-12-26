// What the site uses from three.js. build.mjs turns this into vendor/three/three.js: one minified file
// without the unused parts, plus the plain JavaScript decoder for the compressed models.
export {
  BackSide, BufferAttribute, BufferGeometry, CubeCamera, DepthTexture, DoubleSide, FrontSide, HalfFloatType,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, NoColorSpace,
  OrthographicCamera, PerspectiveCamera, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial,
  SkinnedMesh, SphereGeometry, Texture, UnsignedIntType, Vector2, Vector3, Vector4, WebGLCubeRenderTarget,
  WebGLRenderTarget, WebGLRenderer,
} from "three";
export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export { MeshoptDecoder } from "../node_modules/meshoptimizer/meshopt_decoder_reference.js";
