import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import {
  sampleTrajectoryAtTime,
  simulateTrajectory,
} from '../simulation/ballistics';
import { groundHeightAt } from '../simulation/terrain';
import {
  CameraPreset,
  MortarSettings,
  OrientationSettings,
  TargetInfo,
  TrajectoryResult,
  Vec3,
  WeatherState,
} from '../simulation/types';
import {
  computeActualOthAzimuthMils,
  formatMils,
  milsToDeg,
  milsToRad,
  sightElevToRad,
} from '../simulation/units';
import { mortarAudio } from './audio';
import { computeShellChaseCamera } from './chaseCamera';
import { CloudSystemHandle, createRealisticCloudSystem } from './clouds';
import { create120mmMortarRig, MortarRig } from './mortarModel';
import {
  createAmmoCrateTexture,
  createBarkTexture,
  createCamoNetTexture,
  createCirrusSkyTexture,
  createContactShadowTexture,
  createCraterTexture,
  createFoliageTexture,
  createLogTimberTexture,
  createPaintedMetalBump,
  createPineNeedleTexture,
  createPitEarthTexture,
  createSandbagTextures,
  createShellBodyTexture,
  createSightScaleTexture,
  createStakeTexture,
  createTabletScreenTexture,
  createTarpTexture,
  createTerrainTextures,
  createVolumetricCloudPuffTexture,
  createWoodPlankTexture,
} from './textures';
import { createVegetationSystem, VegetationHandle } from './vegetation';
import {
  create120mmShellMesh,
  createFiringPositionProps,
  createTargetModels,
  createTerrainMesh,
  FiringPositionHandle,
  TerrainHandle,
} from './worldModels';

export type DroneVisionMode = 'eo' | 'flir';

export interface ActiveShotAnimation {
  trajectory: TrajectoryResult;
  settings: MortarSettings;
  elapsedFlightSec: number;
  muzzleFlashTimer: number;
  recoilTimer: number;
  impacted: boolean;
}

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  isFire: boolean;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  startRadius: number;
  endRadius: number;
}

export interface SceneCallbacks {
  onShotImpact?: (
    trajectory: TrajectoryResult,
    settings: MortarSettings
  ) => void;
  onFlightProgress?: (elapsedSec: number, totalSec: number, altM: number) => void;
}

const MAX_TRAIL_POINTS = 160;
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3CamSave = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _color = new THREE.Color();

export class MortarSceneManager {
  public readonly isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private mainCamera: THREE.PerspectiveCamera;
  private droneCamera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private container: HTMLElement;
  private droneContainer: HTMLElement | null = null;

  private mortarRig: MortarRig;
  private pitPropsHandle: FiringPositionHandle;
  private terrainHandle: TerrainHandle;
  private terrainMat: THREE.MeshStandardMaterial;
  private shellMesh: THREE.Group;
  private shellTracerMesh: THREE.Mesh;

  // Shell vapor/smoke ribbon trail (pre-allocated zero-GC)
  private trailPositions: Float32Array;
  private trailLine: THREE.Line;
  private trailMat: THREE.LineBasicMaterial;
  private trailCount = 0;
  private trailFadeTimer = 0;
  private lastTrailSampleSec = -1;

  private trajectoryLine: THREE.Line;
  private trajectoryImpactGroup: THREE.Group;
  private heatMeshes: THREE.Mesh[] = [];
  private cratersGroup: THREE.Group;
  private craterTexture: THREE.CanvasTexture;
  private craterMaterial: THREE.MeshStandardMaterial;
  private impactRing: THREE.Mesh;
  private azimuthGridGroup: THREE.Group;
  private mainDirectionGroup: THREE.Group;
  private othDirectionGroup: THREE.Group;
  private showAzimuthGrid = false;
  private showMainDirection = false;
  private showOthDirection = false;
  private currentOrientation: OrientationSettings = {
    mainDirectionMils: 0,
    aimPointAngleMils: 3000,
  };

  // Pooled particle ring buffer (InstancedMesh)
  private particleMesh: THREE.InstancedMesh;
  private particles: SmokeParticle[] = [];
  private particleCursor = 0;

  // Shockwaves & transient impact fireball
  private shockwaves: ShockwaveRing[] = [];
  private impactFireballMesh: THREE.Mesh;
  private impactFireballMat: THREE.MeshBasicMaterial;
  private impactFireballAge = 99;
  private impactFlashLight: THREE.PointLight;
  private smolderPoints: Vec3[] = [];
  private smolderEmitTimer = 0;

  // Lighting, sky, volumetric clouds & fog for EO / FLIR restoration
  private sky: Sky;
  private cloudSystem: CloudSystemHandle;
  private cloudPuffTex: THREE.CanvasTexture;
  private cirrusTex: THREE.CanvasTexture;
  private sunDir = new THREE.Vector3();
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private vegetation: VegetationHandle;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private muzzleFlashLight: THREE.PointLight;
  private daylightBg = new THREE.Color(0xa5b9c9);
  private flirBg = new THREE.Color(0x101413);
  private fog: THREE.FogExp2;
  private windSpeedMs = 4;
  private windDirMils = 1500;
  private simTimeSec = 0;

  // State
  private targetMortarElevRad = sightElevToRad(700);
  private targetMortarAzRad = 0;
  private targetMortarGonRad = milsToRad(3245);
  private currentMortarElevRad = sightElevToRad(700);
  private currentMortarAzRad = 0;
  private currentMortarGonRad = milsToRad(3245);
  private recoilOffset = 0;

  private titleOrbit = false;
  private titleOrbitAngle = 0.62;
  private cameraPreset: CameraPreset = 'firing_pos';
  private cameraGoalPos = new THREE.Vector3(3.15, groundHeightAt(0, 0) + 1.62, 3.45);
  private cameraGoalTarget = new THREE.Vector3(0.15, groundHeightAt(0, 0) + 0.92, -0.35);
  private cameraTransitioning = false;
  private targetFov = 48;
  private cameraTrauma = 0;
  private followCamOffset = { x: 1.55, y: 1.05, z: 3.6 };
  private followCamInitialized = false;

  // Drone camera spherical orbit around active target
  private droneCenter = new THREE.Vector3(420, groundHeightAt(420, -1590), -1590);
  private droneYaw = 0.55;
  private dronePitch = 0.62;
  private droneDistance = 88;
  private droneZoom: 1 | 2 | 4 = 1;
  private droneVisionMode: DroneVisionMode = 'eo';
  private droneVisible = false;
  private droneDragging = false;
  private droneLastPointer = { x: 0, y: 0 };

  private activeShot: ActiveShotAnimation | null = null;
  private timeScale = 2;
  private showTrajectoryPreview = false;

  private callbacks: SceneCallbacks = {};
  private lastTickMs = performance.now();
  private loopRunning = false;
  private wantLoop = false;
  private loopTimerId = 0;
  private renderRafId = 0;
  private afterDrawTimerId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private disposed = false;
  private lastHudNotify = 0;

  constructor(
    container: HTMLElement,
    targets: TargetInfo[],
    initialTarget: TargetInfo,
    callbacks: SceneCallbacks
  ) {
    this.container = container;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    this.renderer.setSize(container.clientWidth || 1280, container.clientHeight || 720);
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = this.daylightBg.clone();
    this.fog = new THREE.FogExp2(0xa5b9c9, 0.00028);
    this.scene.fog = this.fog;

    // Procedural Daylight Sky Dome (golden late-afternoon azure sky + natural haze horizon)
    this.sky = new Sky();
    this.sky.scale.setScalar(12000);
    const skyUniforms = this.sky.material.uniforms;
    skyUniforms['turbidity'].value = 2.1;
    skyUniforms['rayleigh'].value = 1.35;
    skyUniforms['mieCoefficient'].value = 0.0038;
    skyUniforms['mieDirectionalG'].value = 0.82;
    const phi = THREE.MathUtils.degToRad(90 - 19);
    const theta = THREE.MathUtils.degToRad(122);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    skyUniforms['sunPosition'].value.copy(this.sunDir);
    this.scene.add(this.sky);

    // Multi-layered realistic cirrus dome + volumetric-shaded 3D cumulus banks
    this.cloudPuffTex = createVolumetricCloudPuffTexture();
    this.cirrusTex = createCirrusSkyTexture();
    this.cloudSystem = createRealisticCloudSystem(
      this.cloudPuffTex,
      this.cirrusTex,
      this.sunDir
    );
    this.scene.add(this.cloudSystem.group);

    // Outdoor Sky + Steppe Ground PBR reflection cubemap (replaces indoor studio box)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(200);
    envSky.material.uniforms['turbidity'].value = 2.1;
    envSky.material.uniforms['rayleigh'].value = 1.35;
    envSky.material.uniforms['mieCoefficient'].value = 0.0038;
    envSky.material.uniforms['mieDirectionalG'].value = 0.82;
    envSky.material.uniforms['sunPosition'].value.copy(this.sunDir);
    envScene.add(envSky);

    const envGroundGeo = new THREE.CircleGeometry(180, 24);
    envGroundGeo.rotateX(-Math.PI / 2);
    const envGroundMat = new THREE.MeshBasicMaterial({ color: 0x3b4029 });
    const envGround = new THREE.Mesh(envGroundGeo, envGroundMat);
    envGround.position.y = -2;
    envScene.add(envGround);

    this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.65;
    envSky.geometry.dispose();
    envSky.material.dispose();
    envGroundGeo.dispose();
    envGroundMat.dispose();
    pmrem.dispose();

    // High-contrast outdoor key sun light synced to Sky sun vector + cool sky/ground fill
    this.sunLight = new THREE.DirectionalLight(0xffdfb3, 3.3);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(280);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 520;
    const d = 19;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00038;
    this.sunLight.shadow.normalBias = 0.018;
    this.sunLight.shadow.radius = 1.8;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x7ea6cf, 0.28);
    this.rimLight.position.set(-this.sunDir.x * 160, 95, -this.sunDir.z * 160);
    this.scene.add(this.rimLight);

    this.hemiLight = new THREE.HemisphereLight(0x83add6, 0x3b3727, 0.54);
    this.scene.add(this.hemiLight);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const {
      map: terrainMap,
      bumpMap: terrainBump,
      roughnessMap: terrainRoughness,
    } = createTerrainTextures(maxAniso);
    const { map: pitEarthMap, bumpMap: pitEarthBump } = createPitEarthTexture(maxAniso);
    const { map: sandbagMap, bumpMap: sandbagBump } = createSandbagTextures(maxAniso);
    const { map: logMap, bumpMap: logBump } = createLogTimberTexture(maxAniso);
    const { map: barkTex, bumpMap: barkBump } = createBarkTexture(maxAniso);
    const foliageTex = createFoliageTexture(maxAniso);
    const pineNeedleTex = createPineNeedleTexture(maxAniso);
    const tarpMap = createTarpTexture(maxAniso);
    const woodPlankMap = createWoodPlankTexture(maxAniso);
    const ammoCrateMap = createAmmoCrateTexture(maxAniso);
    const shellBodyMap = createShellBodyTexture(maxAniso);
    const camoNetMap = createCamoNetTexture(maxAniso);
    const metalBump = createPaintedMetalBump(maxAniso);
    const stakeTexture = createStakeTexture(maxAniso);
    const contactShadowTex = createContactShadowTexture();
    const sightScaleTex = createSightScaleTexture(maxAniso);
    const tabletScreenTex = createTabletScreenTexture(maxAniso);
    this.craterTexture = createCraterTexture(maxAniso);
    this.craterMaterial = new THREE.MeshStandardMaterial({
      map: this.craterTexture,
      transparent: true,
      roughness: 0.96,
      metalness: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    // Terrain
    this.terrainHandle = createTerrainMesh(terrainMap, terrainBump, terrainRoughness);
    this.terrainMat = this.terrainHandle.material;
    this.scene.add(this.terrainHandle.mesh);

    // Mortar Firing Position
    const baseY = groundHeightAt(0, 0);
    this.mortarRig = create120mmMortarRig(metalBump, sightScaleTex, this.isSoftwareGl);
    this.mortarRig.root.position.set(0, baseY, 0);
    this.scene.add(this.mortarRig.root);

    this.muzzleFlashLight = new THREE.PointLight(0xffad42, 0, 26, 1.5);
    this.muzzleFlashLight.position.set(0, baseY + 2.1, 0);
    this.scene.add(this.muzzleFlashLight);

    this.impactFlashLight = new THREE.PointLight(0xff9233, 0, 85, 1.35);
    this.impactFlashLight.position.set(0, baseY + 4, -500);
    this.scene.add(this.impactFlashLight);

    this.pitPropsHandle = createFiringPositionProps({
      pitEarthMap,
      pitEarthBump,
      sandbagMap,
      sandbagBump,
      woodPlankMap,
      logMap,
      logBump,
      tarpMap,
      ammoCrateMap,
      shellBodyMap,
      camoNetMap,
      stakeTexture,
      contactShadowTex,
      sightScaleTex,
      tabletScreenTex,
    });
    this.scene.add(this.pitPropsHandle.group);

    // Targets & steppe vegetation
    const { group: targetsGroup, heatMeshes } = createTargetModels(targets);
    this.heatMeshes = heatMeshes;
    this.scene.add(targetsGroup);

    this.vegetation = createVegetationSystem(
      barkTex,
      barkBump,
      foliageTex,
      pineNeedleTex,
      targets
    );
    this.vegetation.updateWind(0, this.windSpeedMs, this.windDirMils);
    this.scene.add(this.vegetation.group);

    // Shell & bright tail tracer glint
    this.shellMesh = create120mmShellMesh(shellBodyMap, 1.45, false, false);
    this.shellTracerMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.92,
      })
    );
    this.shellTracerMesh.position.set(0, -0.05, 0);
    this.shellMesh.add(this.shellTracerMesh);
    this.scene.add(this.shellMesh);

    // Pre-allocated shell flight vapor trail
    this.trailPositions = new Float32Array(MAX_TRAIL_POINTS * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.trailPositions, 3)
    );
    trailGeo.setDrawRange(0, 0);
    this.trailMat = new THREE.LineBasicMaterial({
      color: 0xf7e3be,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.trailLine = new THREE.Line(trailGeo, this.trailMat);
    this.trailLine.frustumCulled = false;
    this.trailLine.visible = false;
    this.scene.add(this.trailLine);

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, baseY + 1, 0),
      new THREE.Vector3(0, baseY + 1, -10),
    ]);
    this.trajectoryLine = new THREE.Line(
      lineGeo,
      new THREE.LineDashedMaterial({
        color: 0xd99b26,
        dashSize: 14,
        gapSize: 8,
        transparent: true,
        opacity: 0.78,
      })
    );
    this.trajectoryLine.visible = false;
    this.scene.add(this.trajectoryLine);

    this.trajectoryImpactGroup = new THREE.Group();
    this.trajectoryImpactGroup.visible = false;
    this.scene.add(this.trajectoryImpactGroup);

    // Blast craters & latest impact beacon
    this.cratersGroup = new THREE.Group();
    this.scene.add(this.cratersGroup);

    this.impactRing = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 5.6, 32),
      new THREE.MeshBasicMaterial({
        color: 0xdc4a38,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      })
    );
    this.impactRing.rotation.x = -Math.PI / 2;
    this.impactRing.visible = false;
    this.scene.add(this.impactRing);

    // Pooled expanding shockwave dust rings
    for (let i = 0; i < 4; i++) {
      const swMat = new THREE.MeshBasicMaterial({
        color: 0xe6d4b3,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const swMesh = new THREE.Mesh(new THREE.RingGeometry(0.72, 1.0, 36), swMat);
      swMesh.rotation.x = -Math.PI / 2;
      swMesh.visible = false;
      this.scene.add(swMesh);
      this.shockwaves.push({
        mesh: swMesh,
        mat: swMat,
        active: false,
        age: 0,
        life: 0.65,
        startRadius: 1,
        endRadius: 24,
      });
    }

    // Transient impact fireball sphere
    this.impactFireballMat = new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.impactFireballMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 2),
      this.impactFireballMat
    );
    this.impactFireballMesh.visible = false;
    this.scene.add(this.impactFireballMesh);

    // 5-degree directional angle grid, ОН, and ОТН
    this.azimuthGridGroup = this.buildAzimuthGridGroup();
    this.azimuthGridGroup.visible = this.showAzimuthGrid;
    this.scene.add(this.azimuthGridGroup);

    this.mainDirectionGroup = new THREE.Group();
    this.mainDirectionGroup.visible = this.showMainDirection;
    this.scene.add(this.mainDirectionGroup);

    this.othDirectionGroup = new THREE.Group();
    this.othDirectionGroup.visible = this.showOthDirection;
    this.scene.add(this.othDirectionGroup);
    this.rebuildDirectionOverlays();

    // Pooled particle ring buffer (220 particles)
    const pGeo = new THREE.IcosahedronGeometry(1, 1);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
    });
    const maxParticles = 220;
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, maxParticles);
    this.particleMesh.frustumCulled = false;
    this.particleMesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(maxParticles * 3),
      3
    );
    for (let i = 0; i < maxParticles; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        startScale: 1,
        endScale: 3,
        isFire: false,
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, _color.setHex(0x888888));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.particleMesh);

    // Cameras
    const w = container.clientWidth || 1280;
    const h = container.clientHeight || 720;
    this.mainCamera = new THREE.PerspectiveCamera(48, w / h, 0.2, 8500);
    this.mainCamera.position.copy(this.cameraGoalPos);

    this.droneCamera = new THREE.PerspectiveCamera(42, 16 / 10, 1, 7500);
    this.focusDroneOnTarget(initialTarget);

    this.controls = new OrbitControls(this.mainCamera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.03;
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 650;
    this.controls.target.copy(this.cameraGoalTarget);

    this.controls.addEventListener('start', () => {
      this.cameraTransitioning = false;
    });
    this.controls.addEventListener('change', () => {
      if (!this.isLoopActive()) {
        this.requestRender();
      }
    });

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.mainCamera);
    }

    window.addEventListener('resize', this.handleResize);
    this.renderFrame();
    this.requestRender();
  }

  public setCallbacks(cb: SceneCallbacks): void {
    this.callbacks = cb;
  }

  public setTitleOrbit(enabled: boolean): void {
    if (this.titleOrbit === enabled) return;
    this.titleOrbit = enabled;
    const baseY = groundHeightAt(0, 0);
    if (enabled) {
      this.titleOrbitAngle = 0.72;
      // Frame mortar pit slightly toward right side so left briefing scrim keeps mortar completely clear
      const rad = 4.35;
      const cx = Math.sin(this.titleOrbitAngle) * rad;
      const cz = Math.cos(this.titleOrbitAngle) * rad;
      this.cameraGoalPos.set(cx, baseY + 1.82, cz);
      this.cameraGoalTarget.set(-0.85, baseY + 0.88, -0.35);
      if (this.isSoftwareGl) {
        this.mainCamera.position.copy(this.cameraGoalPos);
        this.controls.target.copy(this.cameraGoalTarget);
        this.controls.update();
        this.requestRender();
      } else {
        this.cameraTransitioning = true;
        this.ensureLoopRunning();
      }
    } else {
      this.setCameraPreset(this.cameraPreset);
    }
  }

  public markTargetDamaged(pos: Vec3): void {
    if (this.smolderPoints.length < 4) {
      this.smolderPoints.push({ x: pos.x, y: pos.y + 0.7, z: pos.z });
    }
    this.ensureLoopRunning();
  }

  public attachDroneViewport(el: HTMLElement | null): void {
    if (this.droneContainer === el) return;
    if (this.droneContainer) {
      this.droneContainer.removeEventListener('pointerdown', this.onDronePointerDown);
      this.droneContainer.removeEventListener('wheel', this.onDroneWheel);
    }
    this.droneContainer = el;
    if (el) {
      el.addEventListener('pointerdown', this.onDronePointerDown);
      el.addEventListener('wheel', this.onDroneWheel, { passive: false });
    }
    this.requestRender();
  }

  private onDronePointerDown = (e: PointerEvent) => {
    this.droneDragging = true;
    this.droneLastPointer = { x: e.clientX, y: e.clientY };
    window.addEventListener('pointermove', this.onDronePointerMove);
    window.addEventListener('pointerup', this.onDronePointerUp);
  };

  private onDronePointerMove = (e: PointerEvent) => {
    if (!this.droneDragging) return;
    const dx = e.clientX - this.droneLastPointer.x;
    const dy = e.clientY - this.droneLastPointer.y;
    this.droneLastPointer = { x: e.clientX, y: e.clientY };
    this.droneYaw -= dx * 0.007;
    this.dronePitch = THREE.MathUtils.clamp(this.dronePitch + dy * 0.006, 0.25, 1.45);
    this.updateDroneCameraTransform();
    this.requestRender();
  };

  private onDronePointerUp = () => {
    this.droneDragging = false;
    window.removeEventListener('pointermove', this.onDronePointerMove);
    window.removeEventListener('pointerup', this.onDronePointerUp);
  };

  private onDroneWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.droneDistance = THREE.MathUtils.clamp(
      this.droneDistance + e.deltaY * 0.25,
      65,
      460
    );
    this.updateDroneCameraTransform();
    this.requestRender();
  };

  public setDroneVisible(visible: boolean): void {
    this.droneVisible = visible;
    this.requestRender();
  }

  public setDroneVisionMode(mode: DroneVisionMode): void {
    this.droneVisionMode = mode;
    this.requestRender();
  }

  public setDroneZoom(zoom: 1 | 2 | 4): void {
    this.droneZoom = zoom;
    this.droneCamera.fov = 42 / zoom;
    this.droneCamera.updateProjectionMatrix();
    this.requestRender();
  }

  public focusDroneOnTarget(target: TargetInfo): void {
    this.droneCenter.set(target.position.x, target.position.y + 1.5, target.position.z);
    this.droneYaw = 0.55;
    this.dronePitch = 0.62;
    this.droneDistance = 88;
    this.updateDroneCameraTransform();
    if (this.cameraPreset === 'target_area') {
      this.setCameraPreset('target_area', target);
    }
    this.requestRender();
  }

  public focusDroneOnImpact(impact: Vec3): void {
    this.droneCenter.set(impact.x, impact.y + 1.5, impact.z);
    this.updateDroneCameraTransform();
    this.requestRender();
  }

  private updateDroneCameraTransform(): void {
    const horiz = Math.cos(this.dronePitch) * this.droneDistance;
    const vert = Math.sin(this.dronePitch) * this.droneDistance;
    this.droneCamera.position.set(
      this.droneCenter.x + Math.sin(this.droneYaw) * horiz,
      this.droneCenter.y + vert,
      this.droneCenter.z + Math.cos(this.droneYaw) * horiz
    );
    this.droneCamera.lookAt(this.droneCenter);
  }

  public setMortarSettings(settings: MortarSettings, weather?: WeatherState): void {
    this.targetMortarElevRad = sightElevToRad(settings.elevationMils);
    this.targetMortarAzRad = milsToRad(settings.azimuthMils);
    this.targetMortarGonRad = milsToRad(settings.goniometerMils);

    if (weather) {
      this.windSpeedMs = weather.windSpeed;
      this.windDirMils = weather.windDirMils;
      this.vegetation.updateWind(this.simTimeSec, this.windSpeedMs, this.windDirMils);
      const windRad = milsToRad(this.windDirMils);
      this.terrainHandle.updateShader(
        this.simTimeSec,
        -Math.sin(windRad),
        Math.cos(windRad),
        false
      );
      this.pitPropsHandle.updateWind(this.simTimeSec, Math.min(1.6, this.windSpeedMs / 8));
    }

    if (this.cameraPreset === 'sight') {
      this.setCameraPreset('sight');
    }
    if (this.showTrajectoryPreview && weather) {
      this.updateTrajectoryPreview(settings, weather);
    }
    this.ensureLoopRunning();
  }

  public setTrajectoryPreview(
    enabled: boolean,
    settings: MortarSettings,
    weather: WeatherState
  ): void {
    this.showTrajectoryPreview = enabled;
    this.trajectoryLine.visible = enabled;
    this.trajectoryImpactGroup.visible = enabled;
    if (enabled) {
      this.updateTrajectoryPreview(settings, weather);
    }
    this.requestRender();
  }

  public updateTrajectoryPreview(settings: MortarSettings, weather: WeatherState): void {
    this.windSpeedMs = weather.windSpeed;
    this.windDirMils = weather.windDirMils;
    this.vegetation.updateWind(this.simTimeSec, this.windSpeedMs, this.windDirMils);
    if (!this.showTrajectoryPreview) {
      this.requestRender();
      return;
    }
    const sim = simulateTrajectory(settings, weather, { sampleIntervalSec: 0.25, dt: 0.03 });
    const pts = sim.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    this.trajectoryLine.geometry.dispose();
    this.trajectoryLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.trajectoryLine.computeLineDistances();
    this.rebuildTrajectoryImpactMarker(sim.impact);
    this.requestRender();
  }

  private rebuildTrajectoryImpactMarker(impact: Vec3): void {
    while (this.trajectoryImpactGroup.children.length > 0) {
      const child = this.trajectoryImpactGroup.children.pop() as THREE.Object3D;
      if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
      const mat = (child as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    }

    const lift = 0.24;
    const ix = impact.x;
    const iz = impact.z;
    const iy = groundHeightAt(ix, iz) + lift;

    const centerGeo = new THREE.CircleGeometry(1.15, 24);
    centerGeo.rotateX(-Math.PI / 2);
    const centerMat = new THREE.MeshBasicMaterial({
      color: 0xffc13b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const centerMesh = new THREE.Mesh(centerGeo, centerMat);
    centerMesh.position.set(ix, iy + 0.04, iz);
    this.trajectoryImpactGroup.add(centerMesh);

    const ringPts: THREE.Vector3[] = [];
    const segs = 40;
    const ringRadius = 4.2;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const wx = ix + Math.cos(a) * ringRadius;
      const wz = iz + Math.sin(a) * ringRadius;
      ringPts.push(new THREE.Vector3(wx, groundHeightAt(wx, wz) + lift, wz));
    }
    const ringMat = new THREE.LineBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.95,
    });
    this.trajectoryImpactGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), ringMat));

    const tickMat = new THREE.LineBasicMaterial({
      color: 0xffc13b,
      transparent: true,
      opacity: 0.92,
    });
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const tickPts: THREE.Vector3[] = [];
      for (const r of [1.8, 3.8, 6.2]) {
        const wx = ix + dx * r;
        const wz = iz + dz * r;
        tickPts.push(new THREE.Vector3(wx, groundHeightAt(wx, wz) + lift + 0.02, wz));
      }
      this.trajectoryImpactGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(tickPts), tickMat.clone()));
    }
  }

  public setTimeScale(scale: number): void {
    this.timeScale = Math.max(0.1, Math.min(10, scale));
  }

  public setShowAzimuthGrid(enabled: boolean): void {
    this.showAzimuthGrid = enabled;
    this.azimuthGridGroup.visible = enabled;
    this.requestRender();
  }

  public setShowMainDirection(enabled: boolean): void {
    this.showMainDirection = enabled;
    this.mainDirectionGroup.visible = enabled;
    this.requestRender();
  }

  public setShowOthDirection(enabled: boolean): void {
    this.showOthDirection = enabled;
    this.othDirectionGroup.visible = enabled;
    this.requestRender();
  }

  public setOrientation(orientation: OrientationSettings): void {
    if (
      this.currentOrientation.mainDirectionMils === orientation.mainDirectionMils &&
      this.currentOrientation.aimPointAngleMils === orientation.aimPointAngleMils
    ) {
      return;
    }
    this.currentOrientation = { ...orientation };
    this.rebuildDirectionOverlays();
    this.requestRender();
  }

  private overlayHeightAt(x: number, z: number): number {
    const r = Math.hypot(x, z);
    const gY = groundHeightAt(x, z);
    const baseY = groundHeightAt(0, 0);
    if (r >= 2.68 && r <= 5.65) {
      const ang = Math.atan2(x, z);
      if (Math.abs(ang) > 0.56) {
        let bermLift = 0;
        if (r < 3.25) {
          const t = (r - 2.68) / (3.25 - 2.68);
          bermLift = 1.02 * Math.sin((t * Math.PI) / 2);
        } else {
          const t = (r - 3.25) / (5.65 - 3.25);
          bermLift = 1.02 * Math.cos((t * Math.PI) / 2);
        }
        return Math.max(gY, baseY + bermLift) + 0.14;
      }
    }
    return gY + 0.16;
  }

  private createLabelSprite(
    text: string,
    borderColor: string,
    textColor: string,
    scaleW: number,
    scaleH: number
  ): THREE.Sprite {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 68;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = 'rgba(17, 20, 19, 0.90)';
    ctx.fillRect(4, 4, canvas.width - 8, canvas.height - 8);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

    ctx.fillStyle = textColor;
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(scaleW, scaleH, 1);
    return sprite;
  }

  private buildAzimuthGridGroup(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'AzimuthGrid5Deg';

    const finePositions: number[] = [];
    const majorPositions: number[] = [];
    const cardinalPositions: number[] = [];
    const northPositions: number[] = [];

    const radii = [0.8, 1.8, 2.75, 3.15, 3.65, 4.35, 5.5, 8, 12, 16, 24, 38, 60, 95, 145];

    for (let deg = 0; deg < 360; deg += 5) {
      const rad = THREE.MathUtils.degToRad(deg);
      const dx = Math.sin(rad);
      const dz = -Math.cos(rad);

      const bucket =
        deg === 0
          ? northPositions
          : deg % 90 === 0
          ? cardinalPositions
          : deg % 15 === 0
          ? majorPositions
          : finePositions;

      for (let i = 0; i < radii.length - 1; i++) {
        const r0 = radii[i];
        const r1 = radii[i + 1];
        const x0 = dx * r0;
        const z0 = dz * r0;
        const x1 = dx * r1;
        const z1 = dz * r1;
        bucket.push(x0, this.overlayHeightAt(x0, z0), z0);
        bucket.push(x1, this.overlayHeightAt(x1, z1), z1);
      }
    }

    const ringRadii = [2.1, 8, 16, 38, 95, 145];
    for (const r of ringRadii) {
      const targetBucket = r === 16 || r === 38 ? majorPositions : finePositions;
      for (let deg = 0; deg < 360; deg += 5) {
        const a0 = THREE.MathUtils.degToRad(deg);
        const a1 = THREE.MathUtils.degToRad(deg + 5);
        const x0 = Math.sin(a0) * r;
        const z0 = -Math.cos(a0) * r;
        const x1 = Math.sin(a1) * r;
        const z1 = -Math.cos(a1) * r;
        targetBucket.push(x0, this.overlayHeightAt(x0, z0), z0);
        targetBucket.push(x1, this.overlayHeightAt(x1, z1), z1);
      }
    }

    const addSegments = (coords: number[], color: number, opacity: number) => {
      if (coords.length === 0) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(coords, 3));
      const mat = new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      group.add(new THREE.LineSegments(geo, mat));
    };

    addSegments(finePositions, 0x9eb8a6, 0.34);
    addSegments(majorPositions, 0xd8e6dc, 0.56);
    addSegments(cardinalPositions, 0xd99b26, 0.84);
    addSegments(northPositions, 0x62d47c, 0.95);

    const cardinalTag: Record<number, string> = {
      0: '0° Пн',
      90: '90° Сх',
      180: '180° Пд',
      270: '270° Зх',
    };
    for (let deg = 0; deg < 360; deg += 30) {
      const rad = THREE.MathUtils.degToRad(deg);
      const dx = Math.sin(rad);
      const dz = -Math.cos(rad);
      const label = cardinalTag[deg] ?? `${deg}°`;
      const isNorth = deg === 0;
      const isCard = deg % 90 === 0;
      const border = isNorth ? '#62d47c' : isCard ? '#d99b26' : '#6c7c71';
      const txtCol = isNorth ? '#7ff098' : isCard ? '#f2ba49' : '#e4ebe5';

      const sprite = this.createLabelSprite(label, border, txtCol, 2.3, 0.62);
      sprite.position.set(
        dx * 13,
        this.overlayHeightAt(dx * 13, dz * 13) + 0.58,
        dz * 13
      );
      group.add(sprite);
    }

    return group;
  }

  private rebuildDirectionOverlays(): void {
    const ohMils = this.currentOrientation.mainDirectionMils;
    this.rebuildSingleDirectionRay(
      this.mainDirectionGroup,
      ohMils,
      0xf59e0b,
      '#f59e0b',
      '#fde68a',
      'ОН',
      7.2,
      17.5,
      2.7
    );

    const othAzMils = computeActualOthAzimuthMils(
      this.currentOrientation.mainDirectionMils,
      this.currentOrientation.aimPointAngleMils
    );
    this.rebuildSingleDirectionRay(
      this.othDirectionGroup,
      othAzMils,
      0x38e2c4,
      '#38e2c4',
      '#9afae8',
      'ОТН',
      9.5,
      22.5,
      3.1
    );
  }

  private rebuildSingleDirectionRay(
    targetGroup: THREE.Group,
    azimuthMils: number,
    colorHex: number,
    borderColor: string,
    textColor: string,
    tag: string,
    arrowDist: number,
    stakeDist: number,
    labelOffsetY: number
  ): void {
    while (targetGroup.children.length > 0) {
      const obj = targetGroup.children[0];
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      } else if (obj instanceof THREE.Sprite) {
        obj.material.map?.dispose();
        obj.material.dispose();
      }
      targetGroup.remove(obj);
    }

    const azRad = milsToRad(azimuthMils);
    const dx = Math.sin(azRad);
    const dz = -Math.cos(azRad);

    const linePts: THREE.Vector3[] = [];
    const stepRadii = [0, 0.9, 1.8, 2.75, 3.15, 3.65, 4.35, 5.5, 8, 12, 16, 22, 32, 50, 75, 110, 145];
    for (const r of stepRadii) {
      const x = dx * r;
      const z = dz * r;
      linePts.push(new THREE.Vector3(x, this.overlayHeightAt(x, z) + 0.08, z));
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
    });
    targetGroup.add(new THREE.Line(lineGeo, lineMat));

    const arrowX = dx * arrowDist;
    const arrowZ = dz * arrowDist;
    const arrowY = this.overlayHeightAt(arrowX, arrowZ) + 0.14;
    const chevronShape = new THREE.Shape();
    chevronShape.moveTo(0, 0.65);
    chevronShape.lineTo(0.42, -0.35);
    chevronShape.lineTo(0, -0.12);
    chevronShape.lineTo(-0.42, -0.35);
    chevronShape.closePath();
    const chevronGeo = new THREE.ShapeGeometry(chevronShape);
    chevronGeo.rotateX(-Math.PI / 2);
    const arrowMesh = new THREE.Mesh(
      chevronGeo,
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    arrowMesh.position.set(arrowX, arrowY, arrowZ);
    arrowMesh.rotation.y = -azRad;
    targetGroup.add(arrowMesh);

    const stakeX = dx * stakeDist;
    const stakeZ = dz * stakeDist;
    const stakeGroundY = groundHeightAt(stakeX, stakeZ);
    const stakeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 2.4, 10),
      new THREE.MeshBasicMaterial({ color: colorHex })
    );
    stakeMesh.position.set(stakeX, stakeGroundY + 1.2, stakeZ);
    targetGroup.add(stakeMesh);

    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.72, 24),
      new THREE.MeshBasicMaterial({
        color: colorHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(stakeX, stakeGroundY + 0.2, stakeZ);
    targetGroup.add(ringMesh);

    const labelText = `${tag} ${formatMils(azimuthMils)} (${Math.round(milsToDeg(azimuthMils))}°)`;
    const sprite = this.createLabelSprite(labelText, borderColor, textColor, 4.2, 1.05);
    sprite.position.set(stakeX, stakeGroundY + labelOffsetY, stakeZ);
    targetGroup.add(sprite);
  }

  public setCameraPreset(preset: CameraPreset, activeTarget?: TargetInfo): void {
    this.cameraPreset = preset;
    const baseY = groundHeightAt(0, 0);
    if (preset === 'firing_pos') {
      this.cameraGoalPos.set(3.15, baseY + 1.62, 3.45);
      this.cameraGoalTarget.set(0.15, baseY + 0.92, -0.35);
      this.targetFov = 48;
      if (this.isSoftwareGl) {
        this.mainCamera.position.copy(this.cameraGoalPos);
        this.controls.target.copy(this.cameraGoalTarget);
        this.mainCamera.fov = this.targetFov;
        this.mainCamera.updateProjectionMatrix();
        this.controls.update();
        this.cameraTransitioning = false;
        this.requestRender();
      } else {
        this.cameraTransitioning = true;
      }
    } else if (preset === 'sight') {
      this.mortarRig.root.updateMatrixWorld(true);
      this.mortarRig.sightPanoramaHead.getWorldPosition(_vec3A);
      const az = this.targetMortarAzRad;
      const camOffsetX = -0.44 * Math.cos(az) - 0.25 * Math.sin(az);
      const camOffsetZ = -0.44 * Math.sin(az) + 0.25 * Math.cos(az);
      this.cameraGoalPos.set(_vec3A.x + camOffsetX, _vec3A.y + 0.12, _vec3A.z + camOffsetZ);
      this.cameraGoalTarget.set(_vec3A.x, _vec3A.y - 0.04, _vec3A.z);
      this.targetFov = 32;
      if (this.isSoftwareGl) {
        this.mainCamera.position.copy(this.cameraGoalPos);
        this.controls.target.copy(this.cameraGoalTarget);
        this.mainCamera.fov = this.targetFov;
        this.mainCamera.updateProjectionMatrix();
        this.controls.update();
        this.cameraTransitioning = false;
        this.requestRender();
      } else {
        this.cameraTransitioning = true;
      }
    } else if (preset === 'target_area' && activeTarget) {
      this.cameraGoalPos.set(
        activeTarget.position.x + 36,
        activeTarget.position.y + 20,
        activeTarget.position.z + 42
      );
      this.cameraGoalTarget.copy(
        _vec3A.set(activeTarget.position.x, activeTarget.position.y + 1.5, activeTarget.position.z)
      );
      this.targetFov = 46;
      if (this.isSoftwareGl) {
        this.mainCamera.position.copy(this.cameraGoalPos);
        this.controls.target.copy(this.cameraGoalTarget);
        this.mainCamera.fov = this.targetFov;
        this.mainCamera.updateProjectionMatrix();
        this.controls.update();
        this.cameraTransitioning = false;
        this.requestRender();
      } else {
        this.cameraTransitioning = true;
      }
    } else if (preset === 'follow_shell') {
      this.cameraTransitioning = false;
      this.followCamInitialized = false;
      this.targetFov = 52;
      const prevDamping = this.controls.enableDamping;
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = prevDamping;
    }
    this.ensureLoopRunning();
  }

  public fireShot(settings: MortarSettings, weather: WeatherState): TrajectoryResult {
    const trajectory = simulateTrajectory(settings, weather, {
      sampleIntervalSec: 0.08,
      dt: 0.03,
    });

    // Snap mortar to exact firing angles
    this.targetMortarElevRad = sightElevToRad(settings.elevationMils);
    this.targetMortarAzRad = milsToRad(settings.azimuthMils);
    this.targetMortarGonRad = milsToRad(settings.goniometerMils);
    this.currentMortarElevRad = this.targetMortarElevRad;
    this.currentMortarAzRad = this.targetMortarAzRad;
    this.currentMortarGonRad = this.targetMortarGonRad;
    this.recoilOffset = 0.145;
    this.mortarRig.updatePose(
      this.currentMortarElevRad,
      this.currentMortarAzRad,
      this.recoilOffset,
      this.currentMortarGonRad
    );

    // Muzzle blast particles, shockwave, camera micro-shake & transient flash illumination
    this.mortarRig.muzzlePoint.getWorldPosition(_vec3A);
    this.muzzleFlashLight.position.copy(_vec3A);
    this.muzzleFlashLight.intensity = 26;
    this.spawnBlastParticles(_vec3A.x, _vec3A.y, _vec3A.z, 16, 0.2, true);
    this.spawnShockwave(_vec3A.x, groundHeightAt(_vec3A.x, _vec3A.z) + 0.14, _vec3A.z, 0.6, 7.5, 0.42);
    if (this.cameraPreset === 'firing_pos' || this.cameraPreset === 'sight') {
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.32);
    }

    // Reset flight trail ribbon
    this.trailCount = 1;
    this.trailPositions[0] = _vec3A.x;
    this.trailPositions[1] = _vec3A.y;
    this.trailPositions[2] = _vec3A.z;
    this.trailLine.geometry.setDrawRange(0, 1);
    this.trailLine.geometry.attributes.position.needsUpdate = true;
    this.trailMat.opacity = 0.72;
    this.trailFadeTimer = 0;
    this.lastTrailSampleSec = 0;
    this.trailLine.visible = true;

    this.activeShot = {
      trajectory,
      settings,
      elapsedFlightSec: 0,
      muzzleFlashTimer: 0.18,
      recoilTimer: 0.35,
      impacted: false,
    };
    this.followCamInitialized = false;
    this.shellMesh.visible = true;
    mortarAudio.playMortarFire(settings.charge);

    this.ensureLoopRunning();
    return trajectory;
  }

  public clearCraters(): void {
    while (this.cratersGroup.children.length > 0) {
      const child = this.cratersGroup.children[0] as THREE.Mesh;
      child.geometry?.dispose();
      this.cratersGroup.remove(child);
    }
    this.smolderPoints = [];
    this.impactRing.visible = false;
    this.trailLine.visible = false;
    this.requestRender();
  }

  private spawnCrater(pos: Vec3): void {
    const crater = new THREE.Mesh(
      new THREE.PlaneGeometry(7.6, 7.6),
      this.craterMaterial
    );
    crater.rotation.x = -Math.PI / 2;
    crater.rotation.z = Math.random() * Math.PI * 2;
    crater.position.set(pos.x, pos.y + 0.08, pos.z);
    this.cratersGroup.add(crater);

    this.impactRing.position.set(pos.x, pos.y + 0.22, pos.z);
    this.impactRing.visible = true;
  }

  private spawnShockwave(
    x: number,
    y: number,
    z: number,
    startRadius: number,
    endRadius: number,
    life: number
  ): void {
    const sw = this.shockwaves.find((s) => !s.active) ?? this.shockwaves[0];
    sw.active = true;
    sw.age = 0;
    sw.life = life;
    sw.startRadius = startRadius;
    sw.endRadius = endRadius;
    sw.mesh.position.set(x, y, z);
    sw.mesh.scale.setScalar(startRadius);
    sw.mat.opacity = 0.85;
    sw.mesh.visible = true;
  }

  private spawnBlastParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    scaleMul: number,
    includeFire: boolean
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      const isFire = includeFire && i < Math.ceil(count * 0.35);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 1.4 * scaleMul;
      p.y = y + Math.random() * 0.6 * scaleMul;
      p.z = z + (Math.random() - 0.5) * 1.4 * scaleMul;
      const angle = Math.random() * Math.PI * 2;
      const spread = (1.5 + Math.random() * 5.8) * scaleMul;
      p.vx = Math.cos(angle) * spread;
      p.vy = (isFire ? 6.5 : 3.6 + Math.random() * 8.5) * scaleMul;
      p.vz = Math.sin(angle) * spread;
      p.age = 0;
      p.life = isFire ? 0.38 + Math.random() * 0.22 : 2.8 + Math.random() * 2.4;
      p.startScale = (isFire ? 1.25 : 1.05) * scaleMul;
      p.endScale = (isFire ? 4.0 : 8.2) * scaleMul;
      p.isFire = isFire;
    }
  }

  private isLoopActive(): boolean {
    if (!this.isSoftwareGl) {
      // On GPU, run silky 60Hz ambient wind/cloud/title-orbit animation smoothly
      return true;
    }
    const mortarMoving =
      Math.abs(this.targetMortarElevRad - this.currentMortarElevRad) > 0.0005 ||
      Math.abs(this.targetMortarAzRad - this.currentMortarAzRad) > 0.0005 ||
      Math.abs(this.targetMortarGonRad - this.currentMortarGonRad) > 0.0005 ||
      this.recoilOffset > 0.001 ||
      this.muzzleFlashLight.intensity > 0.05 ||
      this.impactFlashLight.intensity > 0.05 ||
      this.cameraTrauma > 0.01;
    const particlesAlive = this.particles.some((p) => p.active);
    const shockwavesAlive = this.shockwaves.some((s) => s.active);
    const fovMoving = Math.abs(this.mainCamera.fov - this.targetFov) > 0.05;
    return Boolean(
      this.activeShot ||
        mortarMoving ||
        particlesAlive ||
        shockwavesAlive ||
        fovMoving ||
        this.trailFadeTimer > 0 ||
        this.cameraTransitioning
    );
  }

  private ensureLoopRunning(): void {
    if (this.disposed || this.loopRunning) return;
    if (this.renderBusy) {
      this.wantLoop = true;
      return;
    }
    this.wantLoop = false;
    this.loopRunning = true;
    this.lastTickMs = performance.now();
    this.tick();
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTickMs) / 1000;
    this.lastTickMs = now;
    const dt = Math.min(rawDt || 0.016, 0.05);

    this.stepSimulation(dt);
    this.renderFrame();

    if (this.isLoopActive()) {
      if (this.isSoftwareGl) {
        this.afterDraw((id) => {
          this.loopTimerId = id;
        }, this.tick);
      } else {
        this.loopTimerId = requestAnimationFrame(this.tick);
      }
    } else {
      this.loopRunning = false;
      this.loopTimerId = 0;
      if (this.renderDirty) {
        this.renderDirty = false;
        this.requestRender();
      }
    }
  };

  private stepSimulation(dt: number): void {
    this.simTimeSec += dt;

    // Wind-driven grass waves, cloud shadow drift, high-altitude cloud canopy, and camo net flutter
    const windRad = milsToRad(this.windDirMils);
    const windDirX = -Math.sin(windRad);
    const windDirZ = Math.cos(windRad);
    this.vegetation.updateWind(this.simTimeSec, this.windSpeedMs, this.windDirMils);
    this.terrainHandle.updateShader(this.simTimeSec, windDirX, windDirZ, false);
    this.pitPropsHandle.updateWind(this.simTimeSec, Math.min(1.6, this.windSpeedMs / 8));
    this.cloudSystem.update(
      this.simTimeSec,
      windDirX,
      windDirZ,
      this.windSpeedMs,
      this.sunDir
    );

    // Smooth mortar aiming articulation
    this.currentMortarElevRad = THREE.MathUtils.damp(
      this.currentMortarElevRad,
      this.targetMortarElevRad,
      9,
      dt
    );
    let azDiff = this.targetMortarAzRad - this.currentMortarAzRad;
    if (azDiff > Math.PI) azDiff -= Math.PI * 2;
    if (azDiff < -Math.PI) azDiff += Math.PI * 2;
    this.currentMortarAzRad += azDiff * (1 - Math.exp(-9 * dt));

    let gonDiff = this.targetMortarGonRad - this.currentMortarGonRad;
    if (gonDiff > Math.PI) gonDiff -= Math.PI * 2;
    if (gonDiff < -Math.PI) gonDiff += Math.PI * 2;
    this.currentMortarGonRad += gonDiff * (1 - Math.exp(-11 * dt));

    this.recoilOffset = THREE.MathUtils.damp(this.recoilOffset, 0, 12, dt);
    this.muzzleFlashLight.intensity = THREE.MathUtils.damp(
      this.muzzleFlashLight.intensity,
      0,
      24,
      dt
    );
    this.impactFlashLight.intensity = THREE.MathUtils.damp(
      this.impactFlashLight.intensity,
      0,
      14,
      dt
    );
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 1.45);

    this.mortarRig.updatePose(
      this.currentMortarElevRad,
      this.currentMortarAzRad,
      this.recoilOffset,
      this.currentMortarGonRad
    );

    // Smooth FOV easing
    if (Math.abs(this.mainCamera.fov - this.targetFov) > 0.02) {
      this.mainCamera.fov = THREE.MathUtils.damp(this.mainCamera.fov, this.targetFov, 7, dt);
      this.mainCamera.updateProjectionMatrix();
    }

    // Live title-screen cinematic orbit (GPU) or smooth preset transitions
    if (this.titleOrbit && !this.cameraTransitioning && !this.isSoftwareGl) {
      const baseY = groundHeightAt(0, 0);
      this.titleOrbitAngle += dt * 0.095;
      const rad = 4.35;
      this.mainCamera.position.set(
        Math.sin(this.titleOrbitAngle) * rad,
        baseY + 1.82 + Math.sin(this.simTimeSec * 0.35) * 0.08,
        Math.cos(this.titleOrbitAngle) * rad
      );
      this.controls.target.set(-0.85, baseY + 0.88, -0.35);
    } else if (this.cameraTransitioning) {
      const alpha = 1 - Math.exp(-7 * dt);
      this.mainCamera.position.lerp(this.cameraGoalPos, alpha);
      this.controls.target.lerp(this.cameraGoalTarget, alpha);
      if (
        this.mainCamera.position.distanceTo(this.cameraGoalPos) < 0.04 &&
        this.controls.target.distanceTo(this.cameraGoalTarget) < 0.04
      ) {
        this.cameraTransitioning = false;
      }
    }

    // Fade out shell vapor ribbon after impact
    if (this.trailFadeTimer > 0) {
      this.trailFadeTimer = Math.max(0, this.trailFadeTimer - dt);
      this.trailMat.opacity = 0.72 * (this.trailFadeTimer / 3.2);
      if (this.trailFadeTimer === 0) {
        this.trailLine.visible = false;
      }
    }

    // Active shell flight
    if (this.activeShot && !this.activeShot.impacted) {
      const shot = this.activeShot;
      shot.elapsedFlightSec += dt * this.timeScale;

      if (shot.elapsedFlightSec >= shot.trajectory.flightTime) {
        shot.impacted = true;
        this.shellMesh.visible = false;
        const imp = shot.trajectory.impact;

        // Append exact impact endpoint to trail ribbon and start slow fade
        if (this.trailCount < MAX_TRAIL_POINTS) {
          const idx = this.trailCount * 3;
          this.trailPositions[idx] = imp.x;
          this.trailPositions[idx + 1] = imp.y;
          this.trailPositions[idx + 2] = imp.z;
          this.trailCount++;
          this.trailLine.geometry.setDrawRange(0, this.trailCount);
          this.trailLine.geometry.attributes.position.needsUpdate = true;
        }
        this.trailFadeTimer = 3.2;

        if (this.cameraPreset === 'follow_shell') {
          const finalPt = sampleTrajectoryAtTime(shot.trajectory, shot.trajectory.flightTime);
          const chase = computeShellChaseCamera({
            shellX: imp.x,
            shellY: imp.y,
            shellZ: imp.z,
            vx: finalPt.vx,
            vy: finalPt.vy,
            vz: finalPt.vz,
            fallbackAzimuthRad: this.currentMortarAzRad,
            prevOffset: this.followCamOffset,
            initialized: this.followCamInitialized,
            dt,
            groundHeightAt,
          });
          this.followCamOffset = chase.offset;
          this.followCamInitialized = true;
          this.controls.target.set(chase.target.x, chase.target.y, chase.target.z);
          this.mainCamera.position.set(chase.position.x, chase.position.y, chase.position.z);
          this.mainCamera.lookAt(this.controls.target);
          const prevDamping = this.controls.enableDamping;
          this.controls.enableDamping = false;
          this.controls.update();
          this.controls.enableDamping = prevDamping;
        }

        this.spawnCrater(imp);
        this.spawnBlastParticles(imp.x, imp.y + 0.5, imp.z, 40, 3.0, true);
        this.spawnShockwave(imp.x, imp.y + 0.16, imp.z, 1.4, 26, 0.72);
        this.impactFlashLight.position.set(imp.x, imp.y + 4.5, imp.z);
        this.impactFlashLight.intensity = 65;
        this.impactFireballMesh.position.set(imp.x, imp.y + 1.2, imp.z);
        this.impactFireballMesh.visible = true;
        this.impactFireballAge = 0;

        const distToCam = this.mainCamera.position.distanceTo(_vec3A.set(imp.x, imp.y, imp.z));
        if (distToCam < 250) {
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
        }

        mortarAudio.playImpactExplosion(1);
        this.callbacks.onFlightProgress?.(
          shot.trajectory.flightTime,
          shot.trajectory.flightTime,
          0
        );
        this.callbacks.onShotImpact?.(shot.trajectory, shot.settings);
        this.activeShot = null;
      } else {
        const pt = sampleTrajectoryAtTime(shot.trajectory, shot.elapsedFlightSec);
        this.shellMesh.position.set(pt.x, pt.y, pt.z);
        _vec3B.set(pt.vx, pt.vy, pt.vz).normalize();
        _quat.setFromUnitVectors(_up, _vec3B);
        this.shellMesh.quaternion.copy(_quat);

        // Append vapor trail sample + subtle trailing smoke puffs
        const trailInterval = Math.max(0.06, shot.trajectory.flightTime / (MAX_TRAIL_POINTS - 4));
        if (
          shot.elapsedFlightSec - this.lastTrailSampleSec >= trailInterval &&
          this.trailCount < MAX_TRAIL_POINTS - 1
        ) {
          this.lastTrailSampleSec = shot.elapsedFlightSec;
          const idx = this.trailCount * 3;
          this.trailPositions[idx] = pt.x;
          this.trailPositions[idx + 1] = pt.y;
          this.trailPositions[idx + 2] = pt.z;
          this.trailCount++;
          this.trailLine.geometry.setDrawRange(0, this.trailCount);
          this.trailLine.geometry.attributes.position.needsUpdate = true;

          if (this.trailCount % 2 === 0 && shot.elapsedFlightSec < 4.5) {
            this.spawnBlastParticles(pt.x, pt.y, pt.z, 1, 0.16, false);
          }
        }

        if (this.cameraPreset === 'follow_shell') {
          const chase = computeShellChaseCamera({
            shellX: pt.x,
            shellY: pt.y,
            shellZ: pt.z,
            vx: pt.vx,
            vy: pt.vy,
            vz: pt.vz,
            fallbackAzimuthRad: this.currentMortarAzRad,
            prevOffset: this.followCamOffset,
            initialized: this.followCamInitialized,
            dt,
            groundHeightAt,
          });
          this.followCamOffset = chase.offset;
          this.followCamInitialized = true;
          this.controls.target.set(chase.target.x, chase.target.y, chase.target.z);
          this.mainCamera.position.set(chase.position.x, chase.position.y, chase.position.z);
          this.mainCamera.lookAt(this.controls.target);
        }

        const nowMs = performance.now();
        if (nowMs - this.lastHudNotify > 100) {
          this.lastHudNotify = nowMs;
          this.callbacks.onFlightProgress?.(
            shot.elapsedFlightSec,
            shot.trajectory.flightTime,
            Math.max(0, Math.round(pt.y - groundHeightAt(pt.x, pt.z)))
          );
        }
      }
    }

    // Smoldering smoke puffs on hit targets
    if (this.smolderPoints.length > 0 && !this.isSoftwareGl) {
      this.smolderEmitTimer += dt;
      if (this.smolderEmitTimer > 0.42) {
        this.smolderEmitTimer = 0;
        for (const sp of this.smolderPoints) {
          this.spawnBlastParticles(sp.x, sp.y, sp.z, 1, 0.72, false);
        }
      }
    }

    // Update shockwave rings
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.age += dt;
      if (sw.age >= sw.life) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const u = sw.age / sw.life;
      const easeOut = 1 - Math.pow(1 - u, 2.2);
      const r = THREE.MathUtils.lerp(sw.startRadius, sw.endRadius, easeOut);
      sw.mesh.scale.setScalar(r);
      sw.mat.opacity = 0.8 * Math.pow(1 - u, 1.8);
    }

    // Update transient impact fireball
    if (this.impactFireballMesh.visible) {
      this.impactFireballAge += dt;
      const fbLife = 0.36;
      if (this.impactFireballAge >= fbLife) {
        this.impactFireballMesh.visible = false;
      } else {
        const u = this.impactFireballAge / fbLife;
        const s = THREE.MathUtils.lerp(1.6, 8.2, Math.sqrt(u));
        this.impactFireballMesh.scale.set(s, s * 0.82, s);
        this.impactFireballMat.opacity = 0.92 * (1 - u);
        this.impactFireballMat.color.setHex(u < 0.35 ? 0xffe08a : 0xff7b29);
      }
    }

    // Update pooled particles with wind advection
    const windAdvX = windDirX * this.windSpeedMs * 0.42;
    const windAdvZ = windDirZ * this.windSpeedMs * 0.42;
    let anyParticleUpdated = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticleUpdated = true;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      const u = p.age / p.life;
      p.x += (p.vx + (p.isFire ? 0 : windAdvX * u)) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + (p.isFire ? 0 : windAdvZ * u)) * dt;
      p.vx *= 1 - 1.4 * dt;
      p.vz *= 1 - 1.4 * dt;
      p.vy *= 1 - 0.8 * dt;

      const s = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.sqrt(u));
      const fadeScale = s * (1 - u * 0.35);
      _vec3A.set(p.x, p.y, p.z);
      _quat.identity();
      _scale.set(fadeScale, fadeScale, fadeScale);
      _mat4.compose(_vec3A, _quat, _scale);
      this.particleMesh.setMatrixAt(i, _mat4);

      if (p.isFire) {
        _color.setHex(u < 0.4 ? 0xffc663 : 0xe05a2b);
      } else {
        const g = THREE.MathUtils.lerp(0.26, 0.64, u);
        _color.setRGB(g, g, g);
      }
      this.particleMesh.setColorAt(i, _color);
    }

    if (anyParticleUpdated) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }

    const isChasingShell =
      this.cameraPreset === 'follow_shell' &&
      Boolean(this.activeShot && !this.activeShot.impacted);
    if (!isChasingShell) {
      this.controls.update();
      const minCamY = groundHeightAt(this.mainCamera.position.x, this.mainCamera.position.z) + 0.55;
      if (this.mainCamera.position.y < minCamY) {
        this.mainCamera.position.y = minCamY;
      }
    }
  }

  private renderFrame(): void {
    const canvas = this.renderer.domElement;
    const width = this.container.clientWidth || canvas.clientWidth;
    const height = this.container.clientHeight || canvas.clientHeight;
    if (width <= 0 || height <= 0) return;

    // Apply decaying trauma camera micro-shake right before render and restore cleanly
    const shakeSq = this.cameraTrauma * this.cameraTrauma;
    const hasShake = shakeSq > 0.0005;
    if (hasShake) {
      _vec3CamSave.copy(this.mainCamera.position);
      const amp = shakeSq * 0.16;
      this.mainCamera.position.x += Math.sin(this.simTimeSec * 47.0) * amp;
      this.mainCamera.position.y += Math.cos(this.simTimeSec * 53.0) * amp * 0.8;
      this.mainCamera.position.z += Math.sin(this.simTimeSec * 41.0 + 1.3) * amp;
    }

    // 1. Main 3D Viewport
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, width, height);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, this.mainCamera);

    if (hasShake) {
      this.mainCamera.position.copy(_vec3CamSave);
    }

    // 2. Separate UAV Drone Video Viewport (if mounted & visible)
    if (this.droneVisible && this.droneContainer) {
      const rect = this.droneContainer.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      if (rect.width > 12 && rect.height > 12) {
        const vx = Math.max(0, Math.round(rect.left - canvasRect.left));
        const vy = Math.max(0, Math.round(canvasRect.bottom - rect.bottom));
        const vw = Math.min(width - vx, Math.round(rect.width));
        const vh = Math.min(height - vy, Math.round(rect.height));

        if (vw > 4 && vh > 4) {
          this.droneCamera.aspect = vw / vh;
          this.droneCamera.updateProjectionMatrix();

          const isFlir = this.droneVisionMode === 'flir';
          const windRad = milsToRad(this.windDirMils);
          const windDirX = -Math.sin(windRad);
          const windDirZ = Math.cos(windRad);

          if (isFlir) {
            this.sky.visible = false;
            this.cloudSystem.setFlirMode(true);
            this.vegetation.setFlirMode(true);
            this.terrainHandle.updateShader(this.simTimeSec, windDirX, windDirZ, true);
            this.scene.background = this.flirBg;
            this.fog.color.copy(this.flirBg);
            this.terrainMat.color.setHex(0x3a403f);
            this.sunLight.intensity = 0.9;
            this.rimLight.intensity = 0.2;
            this.hemiLight.intensity = 0.4;
            for (const m of this.heatMeshes) {
              const mat = m.material as THREE.MeshStandardMaterial;
              mat.emissive.setHex(0xe8ede8);
              mat.emissiveIntensity = 1.25;
            }
          }

          this.renderer.setScissorTest(true);
          this.renderer.setViewport(vx, vy, vw, vh);
          this.renderer.setScissor(vx, vy, vw, vh);
          this.renderer.clear(true, true, true);
          this.renderer.render(this.scene, this.droneCamera);
          this.renderer.setScissorTest(false);

          if (isFlir) {
            this.sky.visible = true;
            this.cloudSystem.setFlirMode(false);
            this.vegetation.setFlirMode(false);
            this.terrainHandle.updateShader(this.simTimeSec, windDirX, windDirZ, false);
            this.scene.background = this.daylightBg;
            this.fog.color.setHex(0xa5b9c9);
            this.terrainMat.color.setHex(0xffffff);
            this.sunLight.intensity = 3.3;
            this.rimLight.intensity = 0.28;
            this.hemiLight.intensity = 0.54;
            for (const m of this.heatMeshes) {
              const mat = m.material as THREE.MeshStandardMaterial;
              mat.emissive.setHex(0x000000);
              mat.emissiveIntensity = 0;
            }
          }
        }
      }
    }
  }

  public requestRender(): void {
    if (this.disposed) return;
    if (this.loopRunning || this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.renderRafId = requestAnimationFrame(() => {
      this.renderRafId = 0;
      if (this.disposed) return;
      if (this.loopRunning) {
        this.renderBusy = false;
        return;
      }
      this.renderDirty = false;
      this.controls.update();
      const minCamY = groundHeightAt(this.mainCamera.position.x, this.mainCamera.position.z) + 0.55;
      if (this.mainCamera.position.y < minCamY) {
        this.mainCamera.position.y = minCamY;
      }
      this.renderFrame();
      const done = () => {
        this.renderBusy = false;
        if (this.disposed) return;
        if (this.wantLoop) {
          this.ensureLoopRunning();
        } else if (this.renderDirty) {
          this.renderDirty = false;
          this.requestRender();
        }
      };
      if (this.isSoftwareGl) {
        this.afterDraw((id) => {
          this.afterDrawTimerId = id;
        }, done);
      } else {
        done();
      }
    });
  }

  private afterDraw(setTimerId: (id: number) => void, cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        setTimerId(window.setTimeout(poll, 5));
      } else {
        if (sync) gl.deleteSync(sync);
        setTimerId(window.setTimeout(cb, 80));
      }
    };
    setTimerId(window.setTimeout(poll, 5));
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.mainCamera.aspect = w / h;
    this.mainCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.requestRender();
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.loopTimerId);
    cancelAnimationFrame(this.renderRafId);
    clearTimeout(this.loopTimerId);
    clearTimeout(this.afterDrawTimerId);
    this.loopRunning = false;
    this.renderBusy = false;
    this.loopTimerId = 0;
    this.renderRafId = 0;
    this.afterDrawTimerId = 0;
  };

  private onContextRestored = (): void => {
    this.requestRender();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.loopTimerId);
    cancelAnimationFrame(this.renderRafId);
    clearTimeout(this.loopTimerId);
    clearTimeout(this.afterDrawTimerId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.onDronePointerMove);
    window.removeEventListener('pointerup', this.onDronePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.attachDroneViewport(null);
    this.trajectoryLine.geometry.dispose();
    (this.trajectoryLine.material as THREE.Material).dispose();
    this.trailLine.geometry.dispose();
    this.trailMat.dispose();
    this.craterMaterial.dispose();
    this.craterTexture.dispose();
    this.cloudPuffTex.dispose();
    this.cirrusTex.dispose();
    this.cloudSystem.dispose();
    this.envRenderTarget?.dispose();
    for (const sw of this.shockwaves) {
      sw.mesh.geometry.dispose();
      sw.mat.dispose();
    }
    this.impactFireballMesh.geometry.dispose();
    this.impactFireballMat.dispose();
    while (this.trajectoryImpactGroup.children.length > 0) {
      const child = this.trajectoryImpactGroup.children.pop() as THREE.Object3D;
      if ((child as THREE.Mesh).geometry) (child as THREE.Mesh).geometry.dispose();
      const mat = (child as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    }
    this.vegetation.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
