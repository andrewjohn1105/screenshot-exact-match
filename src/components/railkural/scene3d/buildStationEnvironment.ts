import * as THREE from "three";

import type { SignalTone } from "@/lib/railkural/status";

import {
  createBallastTexture,
  createContactShadowTexture,
  createLedBloomGlowTexture,
  createPlatformDeckTexture,
  createTactileStripTexture,
} from "./materials";

export const STATION_SKY_COLOR = 0x161b2c;
export const MAIN_TRACK_Z = -2.4;
export const LOOP_TRACK_Z = -7.6;
export const SIDING_TRACK_Z = -12.8;
export const RAIL_TOP_Y = 0.25;
export const PLATFORM_DECK_Y = 1.05;

export interface StationEnvironmentRig {
  root: THREE.Group;
  keyLight: THREE.DirectionalLight;
  setSignalTone: (tone: SignalTone) => void;
  updateClock: (date: Date) => void;
  trilingualBoardMaterial: THREE.MeshStandardMaterial;
  platformLedMaterial: THREE.MeshStandardMaterial;
  ledGlowMaterial: THREE.MeshBasicMaterial;
  ledSpillLight: THREE.PointLight;
  dispose: () => void;
}

const PASSENGER_PALETTE = [
  0xde6b35, // saffron kurta
  0x2c6fb8, // cobalt shirt
  0xc84b76, // magenta saree
  0x3c8f6e, // emerald tunic
  0xd49b35, // mustard
  0x6b58b8, // indigo
  0xb8463e, // crimson
];

/** Builds a composite 4-part grounded waiting passenger (pivot at y = 0). */
function buildPassenger(
  outfitColor: number,
  heightScale: number,
  withLuggage: boolean,
  shared: {
    trouserMat: THREE.MeshStandardMaterial;
    skinMat: THREE.MeshStandardMaterial;
    luggageMat: THREE.MeshStandardMaterial;
    shadowMat: THREE.MeshBasicMaterial;
  },
): THREE.Group {
  const group = new THREE.Group();

  // Contact shadow disc
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  group.add(shadow);

  // Legs (0 -> 0.78m)
  const legGeo = new THREE.CylinderGeometry(0.065, 0.055, 0.78, 8);
  const leftLeg = new THREE.Mesh(legGeo, shared.trouserMat);
  leftLeg.position.set(-0.09, 0.39, 0);
  leftLeg.castShadow = true;
  const rightLeg = new THREE.Mesh(legGeo, shared.trouserMat);
  rightLeg.position.set(0.09, 0.39, 0);
  rightLeg.castShadow = true;
  group.add(leftLeg, rightLeg);

  // Torso (0.76 -> 1.38m)
  const torsoMat = new THREE.MeshStandardMaterial({
    color: outfitColor,
    roughness: 0.78,
    metalness: 0.04,
  });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.62, 10), torsoMat);
  torso.position.y = 1.07;
  torso.scale.set(1.1, 1, 0.72);
  torso.castShadow = true;
  group.add(torso);

  // Head (1.42 -> 1.66m)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), shared.skinMat);
  head.position.y = 1.52;
  head.castShadow = true;
  group.add(head);

  if (withLuggage) {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.22), shared.luggageMat);
    bag.position.set(0.34, 0.24, 0.06);
    bag.castShadow = true;
    group.add(bag);
  }

  group.scale.setScalar(heightScale);
  return group;
}

/** Builds a composite 5-part railway platform bench (pivot at y = 0). */
function buildBench(
  steelMat: THREE.MeshStandardMaterial,
  woodMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const bench = new THREE.Group();

  const legGeo = new THREE.BoxGeometry(0.07, 0.44, 0.48);
  for (const lx of [-0.95, 0.95]) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(lx, 0.22, 0);
    leg.castShadow = true;
    bench.add(leg);

    const upright = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.06), steelMat);
    upright.position.set(lx, 0.68, 0.21);
    upright.castShadow = true;
    bench.add(upright);
  }

  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 0.48), woodMat);
  seat.position.set(0, 0.46, -0.02);
  seat.castShadow = true;
  seat.receiveShadow = true;
  bench.add(seat);

  const backrest = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 0.05), woodMat);
  backrest.position.set(0, 0.78, 0.21);
  backrest.castShadow = true;
  bench.add(backrest);

  return bench;
}

/** Builds a composite 5-part OHE overhead portal spanning the tracks. */
function buildOhePortal(
  xPos: number,
  steelMat: THREE.MeshStandardMaterial,
  concreteMat: THREE.MeshStandardMaterial,
  insulatorMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const portal = new THREE.Group();
  portal.position.set(xPos, 0, 0);

  const zLeft = 0.25;
  const zRight = -14.4;
  const mastHeight = 6.7;

  for (const z of [zLeft, zRight]) {
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, 0.5), concreteMat);
    plinth.position.set(0, 0.175, z);
    portal.add(plinth);

    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.18, mastHeight, 0.18), steelMat);
    mast.position.set(0, mastHeight / 2 + 0.35, z);
    mast.castShadow = true;
    portal.add(mast);
  }

  // Horizontal portal boom
  const span = Math.abs(zLeft - zRight) + 0.4;
  const centerZ = (zLeft + zRight) / 2;
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.22, span), steelMat);
  boom.position.set(0, 6.4, centerZ);
  boom.castShadow = true;
  portal.add(boom);

  // Insulator & dropper assemblies above track centerlines
  for (const trackZ of [MAIN_TRACK_Z, LOOP_TRACK_Z, SIDING_TRACK_Z]) {
    const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.35, 8), insulatorMat);
    insulator.position.set(0, 6.08, trackZ);
    portal.add(insulator);

    const dropper = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.78, 6), steelMat);
    dropper.position.set(0, 5.6, trackZ);
    portal.add(dropper);
  }

  return portal;
}

export function buildStationEnvironment(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
): StationEnvironmentRig {
  const root = new THREE.Group();
  root.name = "IndianRailwayStation";

  const ballastTex = createBallastTexture(maxAnisotropy);
  const deckTex = createPlatformDeckTexture(maxAnisotropy);
  const tactileTex = createTactileStripTexture(maxAnisotropy);
  const contactShadowTex = createContactShadowTexture();
  const ledGlowTex = createLedBloomGlowTexture();

  // Shared PBR material palette (distinct roughness/metalness contrast)
  const earthMat = new THREE.MeshStandardMaterial({
    color: 0x202229,
    roughness: 0.96,
    metalness: 0.02,
  });
  const ballastMat = new THREE.MeshStandardMaterial({
    map: ballastTex,
    roughness: 0.94,
    metalness: 0.04,
  });
  const sleeperMat = new THREE.MeshStandardMaterial({
    color: 0x525763,
    roughness: 0.88,
    metalness: 0.06,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xbac4d4,
    roughness: 0.24,
    metalness: 0.9,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: deckTex,
    roughness: 0.86,
    metalness: 0.05,
  });
  const platformEdgeMat = new THREE.MeshStandardMaterial({
    color: 0x383d4a,
    roughness: 0.82,
    metalness: 0.08,
  });
  const tactileMat = new THREE.MeshStandardMaterial({
    map: tactileTex,
    roughness: 0.7,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x6c778b,
    roughness: 0.42,
    metalness: 0.72,
  });
  const canopyRoofMat = new THREE.MeshStandardMaterial({
    color: 0x2d3548,
    roughness: 0.56,
    metalness: 0.45,
  });
  const insulatorMat = new THREE.MeshStandardMaterial({
    color: 0xa45435,
    roughness: 0.32,
    metalness: 0.15,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x875c3c,
    roughness: 0.72,
    metalness: 0.05,
  });
  const buildingWallMat = new THREE.MeshStandardMaterial({
    color: 0xc9b99c,
    roughness: 0.88,
    metalness: 0.04,
  });
  const lampEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xffe4ad,
    emissive: 0xffc978,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });

  // 1. Lighting Rig (warm key + cool HemisphereLight fill)
  const hemiLight = new THREE.HemisphereLight(0x88a8f0, 0x241f27, 0.9);
  hemiLight.position.set(0, 40, 0);
  root.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xffdfb8, 2.2);
  keyLight.position.set(24, 34, 22);
  keyLight.castShadow = !isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 110;
  keyLight.shadow.camera.left = -46;
  keyLight.shadow.camera.right = 46;
  keyLight.shadow.camera.top = 28;
  keyLight.shadow.camera.bottom = -28;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  root.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x7ca2e8, 0.75);
  rimLight.position.set(-28, 18, -26);
  root.add(rimLight);

  // Subtle warm canopy lights (no shadows to keep <= 3 shadow casters)
  for (const lx of [-15, 0, 15]) {
    const canopyLight = new THREE.PointLight(0xffcb80, 7.5, 22, 1.8);
    canopyLight.position.set(lx, 4.75, 4.6);
    root.add(canopyLight);
  }

  // 2. Terrain & Natural Horizon Embankment (no boxed indoor walls)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(280, 200), earthMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);

  const farEmbankment = new THREE.Mesh(new THREE.BoxGeometry(260, 1.8, 18), earthMat);
  farEmbankment.position.set(0, 0.85, -34);
  farEmbankment.receiveShadow = true;
  root.add(farEmbankment);

  // 3. Ballast Beds & Dual Metallic Rails (3 parallel railway lines + crossover)
  const trackCenters = [MAIN_TRACK_Z, LOOP_TRACK_Z, SIDING_TRACK_Z];
  for (const tz of trackCenters) {
    const ballast = new THREE.Mesh(new THREE.BoxGeometry(120, 0.08, 3.6), ballastMat);
    ballast.position.set(0, 0.04, tz);
    ballast.receiveShadow = true;
    root.add(ballast);

    for (const railOffset of [-0.84, 0.84]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(120, 0.11, 0.1), railMat);
      rail.position.set(0, RAIL_TOP_Y - 0.055, tz + railOffset);
      rail.castShadow = true;
      root.add(rail);
    }
  }

  // Diagonal crossover switch connecting main & loop tracks (+X end)
  const switchLength = 14.5;
  const switchAngle = Math.atan2(MAIN_TRACK_Z - LOOP_TRACK_Z, 13.4);
  for (const railOffset of [-0.84, 0.84]) {
    const switchRail = new THREE.Mesh(new THREE.BoxGeometry(switchLength, 0.1, 0.09), railMat);
    switchRail.position.set(29, RAIL_TOP_Y - 0.055, (MAIN_TRACK_Z + LOOP_TRACK_Z) / 2 + railOffset);
    switchRail.rotation.y = -switchAngle;
    root.add(switchRail);
  }

  // Instanced Concrete Sleepers (>20 repeated parts -> InstancedMesh + computeBoundingSphere)
  const sleeperSpacing = 0.95;
  const sleeperStartX = -56;
  const sleeperPerTrack = Math.floor(112 / sleeperSpacing);
  const sleeperTotal = sleeperPerTrack * trackCenters.length;
  const sleeperGeo = new THREE.BoxGeometry(0.24, 0.12, 2.55);
  const sleeperInst = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperTotal);
  sleeperInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let sleeperIdx = 0;
  for (const tz of trackCenters) {
    for (let i = 0; i < sleeperPerTrack; i++) {
      dummy.position.set(sleeperStartX + i * sleeperSpacing, 0.1, tz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      sleeperInst.setMatrixAt(sleeperIdx++, dummy.matrix);
    }
  }
  sleeperInst.instanceMatrix.needsUpdate = true;
  sleeperInst.computeBoundingSphere();
  root.add(sleeperInst);

  // 4. Natural Tree Line Along Far Embankment (InstancedMesh with scale/tint variation)
  const treeCount = 42;
  const treeCanopyGeo = new THREE.ConeGeometry(2.1, 5.2, 7);
  const treeTrunkGeo = new THREE.CylinderGeometry(0.26, 0.34, 2.2, 6);
  const treeCanopyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
  });
  const treeTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c26,
    roughness: 0.95,
    metalness: 0.02,
  });
  const treeCanopies = new THREE.InstancedMesh(treeCanopyGeo, treeCanopyMat, treeCount);
  const treeTrunks = new THREE.InstancedMesh(treeTrunkGeo, treeTrunkMat, treeCount);
  const treeColor = new THREE.Color();

  let treeSeed = 9001;
  const nextRand = () => {
    treeSeed = (treeSeed * 16807) % 2147483647;
    return (treeSeed - 1) / 2147483646;
  };

  for (let i = 0; i < treeCount; i++) {
    const tx = -88 + (i / (treeCount - 1)) * 176 + (nextRand() - 0.5) * 3;
    const tz = -26 - nextRand() * 14;
    const s = 0.85 + nextRand() * 0.35; // +-15% scale variation

    dummy.position.set(tx, 1.1 * s, tz);
    dummy.rotation.set(0, nextRand() * Math.PI, 0);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    treeTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tx, 3.7 * s, tz);
    dummy.updateMatrix();
    treeCanopies.setMatrixAt(i, dummy.matrix);

    treeColor.setHSL(0.35 + (nextRand() - 0.5) * 0.05, 0.36, 0.14 + nextRand() * 0.08);
    treeCanopies.setColorAt(i, treeColor);
  }
  treeTrunks.instanceMatrix.needsUpdate = true;
  treeTrunks.computeBoundingSphere();
  treeCanopies.instanceMatrix.needsUpdate = true;
  if (treeCanopies.instanceColor) treeCanopies.instanceColor.needsUpdate = true;
  treeCanopies.computeBoundingSphere();
  root.add(treeTrunks, treeCanopies);

  // 5. OHE Portals & Overhead Catenary Wires
  const oheXPositions = [-45, -35, -25, -15, -5, 5, 15, 25, 35, 45];
  for (const ox of oheXPositions) {
    root.add(buildOhePortal(ox, steelMat, platformEdgeMat, insulatorMat));
  }
  for (const tz of trackCenters) {
    const contactWire = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 110, 6), railMat);
    contactWire.rotation.z = Math.PI / 2;
    contactWire.position.set(0, 5.2, tz);
    root.add(contactWire);

    const catenaryWire = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 110, 6), railMat);
    catenaryWire.rotation.z = Math.PI / 2;
    catenaryWire.position.set(0, 5.9, tz);
    root.add(catenaryWire);
  }

  // 6. Raised Railway Platform, Tactile Strip, Canopy & Station Building
  const platformBody = new THREE.Mesh(new THREE.BoxGeometry(88, 1.05, 12), platformEdgeMat);
  platformBody.position.set(0, 0.525, 6);
  platformBody.receiveShadow = true;
  root.add(platformBody);

  const platformTop = new THREE.Mesh(new THREE.BoxGeometry(88, 0.08, 12.1), concreteMat);
  platformTop.position.set(0, PLATFORM_DECK_Y - 0.04, 6.02);
  platformTop.receiveShadow = true;
  root.add(platformTop);

  // Yellow tactile safety strip (+0.02m above platform deck to prevent Z-fighting)
  const tactileStrip = new THREE.Mesh(new THREE.BoxGeometry(86, 0.02, 0.45), tactileMat);
  tactileStrip.position.set(0, PLATFORM_DECK_Y + 0.01, 0.62);
  tactileStrip.receiveShadow = true;
  root.add(tactileStrip);

  // Canopy shelter structure (x = -24..+24, z = 1.6..9.2)
  for (const px of [-20, -10, 0, 10, 20]) {
    for (const pz of [2.8, 7.6]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.45), platformEdgeMat);
      base.position.set(px, PLATFORM_DECK_Y + 0.125, pz);
      root.add(base);

      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 4.1, 8), steelMat);
      pillar.position.set(px, PLATFORM_DECK_Y + 2.05, pz);
      pillar.castShadow = true;
      root.add(pillar);
    }

    // Cross roof truss beam
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 6.8), steelMat);
    truss.position.set(px, PLATFORM_DECK_Y + 4.15, 5.1);
    root.add(truss);

    // Overhead luminaire tube bar
    const lampBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.22), lampEmissiveMat);
    lampBar.position.set(px, PLATFORM_DECK_Y + 3.98, 4.4);
    root.add(lampBar);
  }

  // Pitched corrugated canopy roof slopes
  const roofFront = new THREE.Mesh(new THREE.BoxGeometry(49, 0.12, 4.2), canopyRoofMat);
  roofFront.position.set(0, PLATFORM_DECK_Y + 4.48, 3.25);
  roofFront.rotation.x = 0.14;
  roofFront.castShadow = true;
  roofFront.receiveShadow = true;
  root.add(roofFront);

  const roofRear = new THREE.Mesh(new THREE.BoxGeometry(49, 0.12, 4.4), canopyRoofMat);
  roofRear.position.set(0, PLATFORM_DECK_Y + 4.48, 7.15);
  roofRear.rotation.x = -0.14;
  roofRear.castShadow = true;
  roofRear.receiveShadow = true;
  root.add(roofRear);

  // Station concourse facade behind platform (z = 12.2)
  const stationFacade = new THREE.Mesh(new THREE.BoxGeometry(44, 5.2, 4.5), buildingWallMat);
  stationFacade.position.set(0, PLATFORM_DECK_Y + 2.6, 14.2);
  stationFacade.receiveShadow = true;
  root.add(stationFacade);

  const parapetTrim = new THREE.Mesh(new THREE.BoxGeometry(44.4, 0.45, 4.8), canopyRoofMat);
  parapetTrim.position.set(0, PLATFORM_DECK_Y + 5.25, 14.2);
  root.add(parapetTrim);

  // Arched station entrance bays (visual depth on facade)
  const archDoorMat = new THREE.MeshStandardMaterial({
    color: 0x262b38,
    roughness: 0.75,
    metalness: 0.15,
  });
  for (const dx of [-12, -4, 4, 12]) {
    const doorway = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.9, 0.25), archDoorMat);
    doorway.position.set(dx, PLATFORM_DECK_Y + 1.45, 11.95);
    root.add(doorway);
  }

  // 7. Station Benches & Waiting Passengers (all grounded flush on PLATFORM_DECK_Y)
  for (const bx of [-12, 0, 12]) {
    const bench = buildBench(steelMat, woodMat);
    bench.position.set(bx, PLATFORM_DECK_Y, 4.4);
    root.add(bench);
  }

  const passengerShared = {
    trouserMat: new THREE.MeshStandardMaterial({
      color: 0x2a3142,
      roughness: 0.85,
      metalness: 0.02,
    }),
    skinMat: new THREE.MeshStandardMaterial({ color: 0x9b6b4d, roughness: 0.72, metalness: 0.02 }),
    luggageMat: new THREE.MeshStandardMaterial({
      color: 0x3b496b,
      roughness: 0.65,
      metalness: 0.15,
    }),
    shadowMat: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  };

  const passengerCoords: Array<{
    x: number;
    z: number;
    rotY: number;
    scale: number;
    bag: boolean;
  }> = [
    { x: -14.5, z: 1.55, rotY: Math.PI, scale: 1.0, bag: true },
    { x: -7.2, z: 1.68, rotY: Math.PI * 0.92, scale: 0.96, bag: false },
    { x: -3.5, z: 2.1, rotY: Math.PI * 1.08, scale: 1.04, bag: true },
    { x: 2.8, z: 1.5, rotY: Math.PI, scale: 0.95, bag: false },
    { x: 6.4, z: 1.95, rotY: Math.PI * 0.88, scale: 1.02, bag: true },
    { x: 11.5, z: 1.6, rotY: Math.PI * 1.05, scale: 0.98, bag: false },
    { x: 16.5, z: 2.25, rotY: Math.PI, scale: 1.0, bag: true },
  ];

  passengerCoords.forEach((p, idx) => {
    const person = buildPassenger(
      PASSENGER_PALETTE[idx % PASSENGER_PALETTE.length]!,
      p.scale,
      p.bag,
      passengerShared,
    );
    person.position.set(p.x, PLATFORM_DECK_Y, p.z);
    person.rotation.y = p.rotY;
    root.add(person);
  });

  // 8. 3-Aspect Indian Railways Starter Signal Post (x = 34, z = -0.35)
  const signalGroup = new THREE.Group();
  signalGroup.position.set(34, 0, -0.35);

  const signalPlinth = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.55), platformEdgeMat);
  signalPlinth.position.y = 0.175;
  signalGroup.add(signalPlinth);

  const signalMast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 4.6, 8), steelMat);
  signalMast.position.y = 2.6;
  signalMast.castShadow = true;
  signalGroup.add(signalMast);

  const signalHeadMat = new THREE.MeshStandardMaterial({
    color: 0x161a24,
    roughness: 0.5,
    metalness: 0.35,
  });
  const signalHead = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.35, 0.48), signalHeadMat);
  signalHead.position.y = 4.65;
  signalGroup.add(signalHead);

  const makeLamp = (color: number, y: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), mat);
    bulb.position.set(-0.14, y, 0);
    signalGroup.add(bulb);
    return mat;
  };
  const stopLampMat = makeLamp(0xef4444, 5.05);
  const cautionLampMat = makeLamp(0xf59e0b, 4.65);
  const goLampMat = makeLamp(0x22c55e, 4.25);

  const setSignalTone = (tone: SignalTone) => {
    stopLampMat.emissiveIntensity = tone === "stop" ? 2.4 : 0.12;
    cautionLampMat.emissiveIntensity = tone === "caution" ? 2.4 : 0.12;
    goLampMat.emissiveIntensity = tone === "go" ? 2.4 : 0.12;
  };
  setSignalTone("caution");
  root.add(signalGroup);

  // 9. Suspended Analog Station Clock (clear of transverse LED board sightline)
  const clockGroup = new THREE.Group();
  clockGroup.position.set(-2.5, PLATFORM_DECK_Y + 3.45, 2.15);

  const clockCase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.18, 20), steelMat);
  clockCase.rotation.x = Math.PI / 2;
  clockGroup.add(clockCase);

  const clockFaceMat = new THREE.MeshStandardMaterial({
    color: 0xf4ecd8,
    emissive: 0x3b3526,
    emissiveIntensity: 0.2,
    roughness: 0.4,
  });
  const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 20), clockFaceMat);
  clockFace.rotation.x = Math.PI / 2;
  clockGroup.add(clockFace);

  const handMat = new THREE.MeshStandardMaterial({ color: 0x161a24, roughness: 0.4 });
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.02), handMat);
  hourHand.geometry.translate(0, 0.08, 0);
  hourHand.position.set(0, 0, -0.11);
  const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.26, 0.02), handMat);
  minuteHand.geometry.translate(0, 0.12, 0);
  minuteHand.position.set(0, 0, -0.115);
  clockGroup.add(hourHand, minuteHand);

  const updateClock = (date: Date) => {
    const hours = date.getHours() % 12;
    const minutes = date.getMinutes();
    hourHand.rotation.z = -((hours + minutes / 60) / 12) * Math.PI * 2;
    minuteHand.rotation.z = -(minutes / 60) * Math.PI * 2;
  };
  updateClock(new Date());
  root.add(clockGroup);

  // 10. Trilingual Station Nameboard Frame (mounted on platform posts at x = -11, z = 5.4)
  const boardGroup = new THREE.Group();
  boardGroup.position.set(-10, PLATFORM_DECK_Y, 6.1);

  for (const bx of [-1.7, 1.7]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.9, 8), steelMat);
    post.position.set(bx, 1.45, 0);
    post.castShadow = true;
    boardGroup.add(post);
  }
  const trilingualBoardMaterial = new THREE.MeshStandardMaterial({
    color: 0xe6c229,
    roughness: 0.55,
    metalness: 0.08,
  });
  const trilingualBoardFace = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.15, 0.12), [
    steelMat,
    steelMat,
    steelMat,
    steelMat,
    trilingualBoardMaterial,
    trilingualBoardMaterial,
  ]);
  trilingualBoardFace.position.y = 2.35;
  trilingualBoardFace.castShadow = true;
  boardGroup.add(trilingualBoardFace);
  root.add(boardGroup);

  // 11. Synchronized Indian Railway Electronic LED Information Display Boards
  const ledCabinetMat = new THREE.MeshStandardMaterial({
    color: 0x1a1f2b,
    roughness: 0.46,
    metalness: 0.68,
  });
  const ledBezelMat = new THREE.MeshStandardMaterial({
    color: 0x3b4459,
    roughness: 0.34,
    metalness: 0.78,
  });
  const platformLedMaterial = new THREE.MeshStandardMaterial({
    color: 0x222222,
    emissive: 0xffffff,
    emissiveIntensity: 1.38,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.05,
  });
  const ledGlowMaterial = new THREE.MeshBasicMaterial({
    map: ledGlowTex,
    transparent: true,
    opacity: 0.12,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const buildLedBoardUnit = (width: number, height: number, depth: number): THREE.Group => {
    const unit = new THREE.Group();

    // Main powder-coated steel chassis
    const housing = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), ledCabinetMat);
    housing.castShadow = true;
    unit.add(housing);

    // Top overhanging rain / glare hood visor
    const hood = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.14, 0.07, depth + 0.18),
      ledBezelMat,
    );
    hood.position.set(0, height / 2 + 0.035, 0);
    unit.add(hood);

    // Lower steel trim rail
    const bottomTrim = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.08, 0.06, depth + 0.06),
      ledBezelMat,
    );
    bottomTrim.position.set(0, -height / 2 - 0.03, 0);
    unit.add(bottomTrim);

    // Side structural end caps
    for (const sx of [-(width / 2 + 0.035), width / 2 + 0.035]) {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(0.07, height + 0.08, depth + 0.06),
        ledBezelMat,
      );
      cap.position.set(sx, 0, 0);
      unit.add(cap);
    }

    // Recessed double-sided glowing LED screens (-Z and +Z faces)
    const screenGeo = new THREE.PlaneGeometry(width - 0.1, height - 0.1);
    const frontScreen = new THREE.Mesh(screenGeo, platformLedMaterial);
    frontScreen.position.set(0, 0, -(depth / 2 + 0.008));
    frontScreen.rotation.y = Math.PI;
    unit.add(frontScreen);

    const backScreen = new THREE.Mesh(screenGeo, platformLedMaterial);
    backScreen.position.set(0, 0, depth / 2 + 0.008);
    unit.add(backScreen);

    // Subtle perimeter amber LED bloom halos facing outward only (never overlapping opposite face)
    const glowGeo = new THREE.PlaneGeometry(width * 1.18, height * 1.32);
    const frontGlow = new THREE.Mesh(glowGeo, ledGlowMaterial);
    frontGlow.position.set(0, 0, -(depth / 2 + 0.03));
    frontGlow.rotation.y = Math.PI;
    unit.add(frontGlow);

    const backGlow = new THREE.Mesh(glowGeo, ledGlowMaterial);
    backGlow.position.set(0, 0, depth / 2 + 0.03);
    unit.add(backGlow);

    return unit;
  };

  // Board 1: Primary Longitudinal Canopy-Edge Platform Board (unobstructed between OHE masts)
  const mainLedMount = new THREE.Group();
  mainLedMount.position.set(-1.8, PLATFORM_DECK_Y + 3.25, 1.25);
  mainLedMount.add(buildLedBoardUnit(5.4, 2.4, 0.24));
  for (const hx of [-1.75, 1.75]) {
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), steelMat);
    hanger.position.set(hx, 1.4, 0);
    mainLedMount.add(hanger);
  }
  root.add(mainLedMount);

  // Subtle warm amber spill light from the main platform LED board (placed below screen to avoid glare)
  const ledSpillLight = new THREE.PointLight(0xffb028, 1.1, 8.5, 2.0);
  ledSpillLight.position.set(-1.8, PLATFORM_DECK_Y + 2.3, -0.5);
  root.add(ledSpillLight);

  // Board 2: Transverse Hanging Platform-Axis Board (centered in canopy aisle between z=2.8 and z=7.6 pillars)
  const transverseLedMount = new THREE.Group();
  transverseLedMount.position.set(-5.2, PLATFORM_DECK_Y + 3.15, 5.15);
  transverseLedMount.rotation.y = Math.PI / 2;
  transverseLedMount.add(buildLedBoardUnit(4.0, 1.95, 0.22));
  for (const hx of [-1.25, 1.25]) {
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8), steelMat);
    hanger.position.set(hx, 1.15, 0);
    transverseLedMount.add(hanger);
  }
  root.add(transverseLedMount);

  // Board 3: Elevated Canopy-Rim Master Gantry Board (birds_eye, front_3q, side_tracking)
  const gantryLedMount = new THREE.Group();
  gantryLedMount.position.set(-1.8, PLATFORM_DECK_Y + 5.35, 1.0);
  const gantryTilted = new THREE.Group();
  gantryTilted.rotation.x = 0.22;
  gantryTilted.add(buildLedBoardUnit(5.8, 2.35, 0.24));
  gantryLedMount.add(gantryTilted);
  for (const gx of [-1.85, 1.85]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.92, 0.14), steelMat);
    strut.position.set(gx, -0.78, 0.12);
    gantryLedMount.add(strut);
  }
  root.add(gantryLedMount);

  return {
    root,
    keyLight,
    setSignalTone,
    updateClock,
    trilingualBoardMaterial,
    platformLedMaterial,
    ledGlowMaterial,
    ledSpillLight,
    dispose: () => {
      contactShadowTex.dispose();
      ledGlowTex.dispose();
    },
  };
}
