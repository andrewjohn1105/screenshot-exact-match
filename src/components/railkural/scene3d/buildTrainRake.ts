import * as THREE from "three";

import {
  COACH_GAP,
  COACH_LENGTH,
  COACH_PITCH,
  LOCO_LENGTH,
  WHEEL_RADIUS,
} from "@/lib/railkural/simulation";

import { MAIN_TRACK_Z, RAIL_TOP_Y } from "./buildStationEnvironment";
import { createContactShadowTexture } from "./materials";

export interface TrainRakeRig {
  root: THREE.Group;
  wheels: THREE.Mesh[];
  headlightBeamMat: THREE.MeshBasicMaterial;
  headlightLampMat: THREE.MeshStandardMaterial;
  tailLampMat: THREE.MeshStandardMaterial;
  locoNumberMaterial: THREE.MeshStandardMaterial;
  coachBadgeMaterials: THREE.MeshStandardMaterial[];
  coachCodes: string[];
  dispose: () => void;
}

function createWheel(
  wheelMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
): THREE.Mesh {
  const wheel = new THREE.Mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.14, 16),
    wheelMat,
  );
  wheel.rotation.x = Math.PI / 2;

  // Inner spoke/hub disc so rotation reads cleanly
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(WHEEL_RADIUS * 0.58, WHEEL_RADIUS * 0.58, 0.16, 8),
    rimMat,
  );
  wheel.add(hub);
  return wheel;
}

function buildBogie(
  xCenter: number,
  axleOffsets: number[],
  frameMat: THREE.MeshStandardMaterial,
  wheelMat: THREE.MeshStandardMaterial,
  rimMat: THREE.MeshStandardMaterial,
  wheelsOut: THREE.Mesh[],
): THREE.Group {
  const bogie = new THREE.Group();
  bogie.position.set(xCenter, WHEEL_RADIUS, 0);

  const sideSpan = axleOffsets[axleOffsets.length - 1]! - axleOffsets[0]! + 1.1;
  const sideBeamGeo = new THREE.BoxGeometry(sideSpan, 0.24, 0.14);
  for (const zSide of [-0.95, 0.95]) {
    const beam = new THREE.Mesh(sideBeamGeo, frameMat);
    beam.position.set(0, 0.08, zSide);
    bogie.add(beam);
  }

  for (const ax of axleOffsets) {
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.85, 8), frameMat);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(ax, 0, 0);
    bogie.add(axle);

    for (const wz of [-0.84, 0.84]) {
      const wheel = createWheel(wheelMat, rimMat);
      wheel.position.set(ax, 0, wz);
      bogie.add(wheel);
      wheelsOut.push(wheel);
    }
  }

  return bogie;
}

/** Builds a composite 10-part Indian Railways WAP electric locomotive (nose at local x = 0). */
function buildWapLocomotive(
  wheelsOut: THREE.Mesh[],
  shared: {
    chassisMat: THREE.MeshStandardMaterial;
    wheelMat: THREE.MeshStandardMaterial;
    rimMat: THREE.MeshStandardMaterial;
    steelMat: THREE.MeshStandardMaterial;
    glassMat: THREE.MeshStandardMaterial;
    shadowMat: THREE.MeshBasicMaterial;
  },
): {
  group: THREE.Group;
  headlightBeamMat: THREE.MeshBasicMaterial;
  headlightLampMat: THREE.MeshStandardMaterial;
  locoNumberMaterial: THREE.MeshStandardMaterial;
} {
  const loco = new THREE.Group();
  const centerOffset = -LOCO_LENGTH / 2;

  // 1. Contact shadow grounded on track bed
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(LOCO_LENGTH + 1.1, 3.3), shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(centerOffset, 0.015, 0);
  loco.add(shadow);

  // 2. Twin Co-Co 3-axle bogies
  loco.add(
    buildBogie(
      centerOffset + 1.65,
      [-0.65, 0, 0.65],
      shared.chassisMat,
      shared.wheelMat,
      shared.rimMat,
      wheelsOut,
    ),
  );
  loco.add(
    buildBogie(
      centerOffset - 1.65,
      [-0.65, 0, 0.65],
      shared.chassisMat,
      shared.wheelMat,
      shared.rimMat,
      wheelsOut,
    ),
  );

  // 3. Heavy underframe & red cowcatcher/cattle guard at front nose
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(LOCO_LENGTH, 0.34, 2.72), shared.chassisMat);
  chassis.position.set(centerOffset, 0.88, 0);
  chassis.castShadow = true;
  loco.add(chassis);

  const bufferBeamMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.45,
    metalness: 0.35,
  });
  const cowcatcher = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 2.55), bufferBeamMat);
  cowcatcher.position.set(-0.08, 0.56, 0);
  loco.add(cowcatcher);

  // 4. Aerodynamic bevelled main body (WAP-7 / WAP-4 Indian Railways livery)
  const locoBodyMat = new THREE.MeshStandardMaterial({
    color: 0xd95626,
    roughness: 0.36,
    metalness: 0.32,
  });
  const creamStripeMat = new THREE.MeshStandardMaterial({
    color: 0xf0e4c8,
    roughness: 0.42,
    metalness: 0.12,
  });

  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(0, 1.05);
  bodyShape.lineTo(-0.35, 2.15);
  bodyShape.lineTo(-0.8, 3.45);
  bodyShape.lineTo(-LOCO_LENGTH + 0.55, 3.45);
  bodyShape.lineTo(-LOCO_LENGTH, 2.95);
  bodyShape.lineTo(-LOCO_LENGTH, 1.05);
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 2.74,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  bodyGeo.translate(0, 0, -1.37);
  const bodyMesh = new THREE.Mesh(bodyGeo, locoBodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  loco.add(bodyMesh);

  // Cream livery waist stripe
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(LOCO_LENGTH - 0.5, 0.28, 2.92),
    creamStripeMat,
  );
  stripe.position.set(centerOffset - 0.15, 2.02, 0);
  loco.add(stripe);

  // 5. Roof equipment deck & exhaust vents
  const roofDeck = new THREE.Mesh(
    new THREE.BoxGeometry(LOCO_LENGTH - 1.6, 0.24, 2.1),
    shared.steelMat,
  );
  roofDeck.position.set(centerOffset - 0.2, 3.6, 0);
  roofDeck.castShadow = true;
  loco.add(roofDeck);

  // 6. Raised Diamond Pantograph reaching OHE contact wire (local y ~ 4.95 -> world 5.2)
  const pantoBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 1.15), shared.chassisMat);
  pantoBase.position.set(centerOffset - 1.2, 3.78, 0);
  loco.add(pantoBase);

  const armMat = new THREE.MeshStandardMaterial({
    color: 0xe25822,
    roughness: 0.38,
    metalness: 0.65,
  });
  for (const armOffset of [-0.28, 0.28]) {
    const lowerArm = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.85, 0.06), armMat);
    lowerArm.position.set(centerOffset - 1.05, 4.15, armOffset);
    lowerArm.rotation.z = 0.55;
    loco.add(lowerArm);

    const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.85, 0.055), armMat);
    upperArm.position.set(centerOffset - 1.05, 4.65, armOffset);
    upperArm.rotation.z = -0.55;
    loco.add(upperArm);
  }
  const collectorShoe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 1.38), shared.steelMat);
  collectorShoe.position.set(centerOffset - 1.28, 4.94, 0);
  loco.add(collectorShoe);

  // 7. Cab windshields & side cab windows
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.68, 2.2), shared.glassMat);
  frontGlass.position.set(-0.52, 2.75, 0);
  frontGlass.rotation.z = 0.34;
  loco.add(frontGlass);

  // 8. Twin LED Headlights + Volumetric Cone Beam
  const headlightLampMat = new THREE.MeshStandardMaterial({
    color: 0xfff3cc,
    emissive: 0xffdf90,
    emissiveIntensity: 2.6,
    roughness: 0.15,
  });
  for (const hz of [-0.72, 0.72]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12), headlightLampMat);
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(-0.18, 1.56, hz);
    loco.add(lamp);
  }
  const upperMarker = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.14, 12),
    headlightLampMat,
  );
  upperMarker.rotation.z = Math.PI / 2;
  upperMarker.position.set(-0.62, 3.16, 0);
  loco.add(upperMarker);

  const headlightBeamMat = new THREE.MeshBasicMaterial({
    color: 0xffe4a0,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamCone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 15, 16, 1, true), headlightBeamMat);
  beamCone.rotation.z = Math.PI / 2;
  beamCone.position.set(7.4, 1.35, 0);
  loco.add(beamCone);

  // 9. Train numberplate boards on both flanks (upgraded dynamically in Stage 4)
  const locoNumberMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4ecd8,
    roughness: 0.45,
    metalness: 0.1,
  });
  for (const nz of [-1.47, 1.47]) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.5, 0.04), locoNumberMaterial);
    plate.position.set(centerOffset, 2.55, nz);
    loco.add(plate);
  }

  return { group: loco, headlightBeamMat, headlightLampMat, locoNumberMaterial };
}

/** Builds a composite 7-part Indian Railways LHB passenger coach (or final SLR guard coach). */
function buildLhbCoach(
  index: number,
  isLastGuardCoach: boolean,
  wheelsOut: THREE.Mesh[],
  shared: {
    chassisMat: THREE.MeshStandardMaterial;
    wheelMat: THREE.MeshStandardMaterial;
    rimMat: THREE.MeshStandardMaterial;
    steelMat: THREE.MeshStandardMaterial;
    coachBodyMat: THREE.MeshStandardMaterial;
    coachRoofMat: THREE.MeshStandardMaterial;
    creamStripeMat: THREE.MeshStandardMaterial;
    windowEmissiveMat: THREE.MeshStandardMaterial;
    shadowMat: THREE.MeshBasicMaterial;
  },
): {
  group: THREE.Group;
  badgeMaterial: THREE.MeshStandardMaterial;
  tailLampMat: THREE.MeshStandardMaterial | null;
} {
  const coach = new THREE.Group();
  const centerX = -(LOCO_LENGTH + COACH_GAP + index * COACH_PITCH + COACH_LENGTH / 2);

  // 1. Contact shadow
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(COACH_LENGTH + 0.5, 3.2), shared.shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(centerX, 0.015, 0);
  coach.add(shadow);

  // 2. Front & rear FIAT bogies
  coach.add(
    buildBogie(
      centerX + 1.95,
      [-0.5, 0.5],
      shared.chassisMat,
      shared.wheelMat,
      shared.rimMat,
      wheelsOut,
    ),
  );
  coach.add(
    buildBogie(
      centerX - 1.95,
      [-0.5, 0.5],
      shared.chassisMat,
      shared.wheelMat,
      shared.rimMat,
      wheelsOut,
    ),
  );

  // 3. Chassis + underslung battery/AC boxes
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(COACH_LENGTH, 0.26, 2.7), shared.chassisMat);
  chassis.position.set(centerX, 0.85, 0);
  chassis.castShadow = true;
  coach.add(chassis);

  const underBox = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.34, 1.9), shared.chassisMat);
  underBox.position.set(centerX, 0.66, 0);
  coach.add(underBox);

  // 4. LHB Coach Body Shell
  const body = new THREE.Mesh(new THREE.BoxGeometry(COACH_LENGTH, 2.28, 2.82), shared.coachBodyMat);
  body.position.set(centerX, 2.1, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  coach.add(body);

  // Cream window band & illuminated passenger windows
  const band = new THREE.Mesh(
    new THREE.BoxGeometry(COACH_LENGTH + 0.02, 0.84, 2.84),
    shared.creamStripeMat,
  );
  band.position.set(centerX, 2.28, 0);
  coach.add(band);

  for (let w = 0; w < 5; w++) {
    const wx = centerX - 2.1 + w * 1.05;
    const winPane = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.52, 2.87),
      shared.windowEmissiveMat,
    );
    winPane.position.set(wx, 2.3, 0);
    coach.add(winPane);
  }

  // 5. Rounded Aluminum Roof + AC Roof Pod
  const roof = new THREE.Mesh(new THREE.BoxGeometry(COACH_LENGTH, 0.22, 2.74), shared.coachRoofMat);
  roof.position.set(centerX, 3.34, 0);
  roof.castShadow = true;
  coach.add(roof);

  const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 1.6), shared.steelMat);
  acPod.position.set(centerX, 3.5, 0);
  coach.add(acPod);

  // Vestibule gangway connector
  const vestibule = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.1, 1.5), shared.chassisMat);
  vestibule.position.set(centerX + COACH_LENGTH / 2 + 0.24, 2.02, 0);
  coach.add(vestibule);

  // 6. Coach designation LED / enamel board on platform & track sides
  const badgeMaterial = new THREE.MeshStandardMaterial({
    color: 0x16120c,
    emissive: 0xffb020,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  for (const bz of [-1.44, 1.44]) {
    const badge = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.46, 0.04), badgeMaterial);
    badge.position.set(centerX, 2.95, bz);
    coach.add(badge);
  }

  // 7. Rear SLR Guard Coach Yellow 'X' & Blinking Red Tail Lamp
  let tailLampMat: THREE.MeshStandardMaterial | null = null;
  if (isLastGuardCoach) {
    const rearX = centerX - COACH_LENGTH / 2 - 0.03;
    const xBarMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0x713f12,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    for (const angle of [Math.PI / 4, -Math.PI / 4]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.45, 0.16), xBarMat);
      bar.position.set(rearX, 2.1, 0);
      bar.rotation.x = angle;
      coach.add(bar);
    }

    tailLampMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff2222,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    });
    const tailLamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), tailLampMat);
    tailLamp.rotation.z = Math.PI / 2;
    tailLamp.position.set(rearX - 0.04, 1.38, 0.72);
    coach.add(tailLamp);
  }

  return { group: coach, badgeMaterial, tailLampMat };
}

export function buildTrainRake(coachCodes: string[]): TrainRakeRig {
  const root = new THREE.Group();
  root.name = "IndianExpressRake";
  root.position.set(0, RAIL_TOP_Y, MAIN_TRACK_Z);

  const contactShadowTex = createContactShadowTexture();
  const shared = {
    chassisMat: new THREE.MeshStandardMaterial({
      color: 0x1e222b,
      roughness: 0.74,
      metalness: 0.58,
    }),
    wheelMat: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.24, metalness: 0.9 }),
    rimMat: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.7 }),
    steelMat: new THREE.MeshStandardMaterial({ color: 0x7a8699, roughness: 0.38, metalness: 0.75 }),
    glassMat: new THREE.MeshStandardMaterial({ color: 0x101828, roughness: 0.1, metalness: 0.88 }),
    coachBodyMat: new THREE.MeshStandardMaterial({
      color: 0x264b8a,
      roughness: 0.4,
      metalness: 0.32,
    }),
    coachRoofMat: new THREE.MeshStandardMaterial({
      color: 0x9aa4b4,
      roughness: 0.44,
      metalness: 0.6,
    }),
    creamStripeMat: new THREE.MeshStandardMaterial({
      color: 0xf0e4c8,
      roughness: 0.48,
      metalness: 0.1,
    }),
    windowEmissiveMat: new THREE.MeshStandardMaterial({
      color: 0xffe4ad,
      emissive: 0xffcc77,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    }),
    shadowMat: new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    }),
  };

  const wheels: THREE.Mesh[] = [];
  const locoBuilt = buildWapLocomotive(wheels, shared);
  root.add(locoBuilt.group);

  const coachBadgeMaterials: THREE.MeshStandardMaterial[] = [];
  let tailLampMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xff2222,
    emissiveIntensity: 2.0,
  });

  coachCodes.forEach((_, idx) => {
    const built = buildLhbCoach(idx, idx === coachCodes.length - 1, wheels, shared);
    root.add(built.group);
    coachBadgeMaterials.push(built.badgeMaterial);
    if (built.tailLampMat) {
      tailLampMat.dispose();
      tailLampMat = built.tailLampMat;
    }
  });

  return {
    root,
    wheels,
    headlightBeamMat: locoBuilt.headlightBeamMat,
    headlightLampMat: locoBuilt.headlightLampMat,
    tailLampMat,
    locoNumberMaterial: locoBuilt.locoNumberMaterial,
    coachBadgeMaterials,
    coachCodes,
    dispose: () => {
      contactShadowTex.dispose();
    },
  };
}
