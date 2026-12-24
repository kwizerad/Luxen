export type ScenarioLang = "rw" | "en" | "fr";

export type ScenarioChapterId =
  | "intersections"
  | "pedestrians"
  | "controls_emergency";

export type RoadLayoutType =
  | "four_way"
  | "t_junction"
  | "roundabout"
  | "crosswalk_straight";

export type ActorKind =
  | "sedan"
  | "truck"
  | "bus"
  | "moto"
  | "ambulance"
  | "pedestrian";

export type SignKind =
  | "stop"
  | "give_way"
  | "priority_road"
  | "roundabout"
  | "pedestrian_crossing";

export type LightState = "green" | "red" | "amber";

export interface LocalizedText {
  rw: string;
  en: string;
  fr: string;
}

export interface RoadSignPlacement {
  id: string;
  kind: SignKind;
  x: number;
  y: number;
  label: LocalizedText;
}

export interface TrafficLightPlacement {
  id: string;
  x: number;
  y: number;
  state: LightState;
  facesDirection: "north" | "south" | "east" | "west";
}

export interface PoliceOfficerPlacement {
  x: number;
  y: number;
  allowAxis: "east_west" | "north_south" | "emergency_east";
  gestureText: LocalizedText;
}

export interface ScenarioActor {
  id: string;
  badge: string;
  kind: ActorKind;
  color: string;
  x: number;
  y: number;
  angle: number;
  turnIntent: "straight" | "left" | "right" | "crosswalk";
  exitPath: Array<{ x: number; y: number; angle: number }>;
  label: LocalizedText;
  wave: number;
}

export interface GazetteCitation {
  decree: string;
  article: LocalizedText;
  principle: LocalizedText;
  explanation: LocalizedText;
  stepReasons: Record<string, LocalizedText>;
}

export interface ScenarioPuzzle {
  id: string;
  chapter: ScenarioChapterId;
  levelNumber: number;
  globalIndex: number;
  layout: RoadLayoutType;
  title: LocalizedText;
  prompt: LocalizedText;
  validOrders: string[][];
  actors: ScenarioActor[];
  signs: RoadSignPlacement[];
  lights?: TrafficLightPlacement[];
  police?: PoliceOfficerPlacement;
  crosswalks?: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    orientation: "horizontal" | "vertical";
  }>;
  citation: GazetteCitation;
}

export interface ScenarioChapterMeta {
  id: ScenarioChapterId;
  number: number;
  title: LocalizedText;
  subtitle: LocalizedText;
  accentColor: string;
}

export const SCENARIO_CHAPTERS: ScenarioChapterMeta[] = [
  {
    id: "intersections",
    number: 1,
    title: {
      rw: "Amasangano n'Uburenganzira bwo Gutambuka",
      en: "Intersections & Right-of-Way Priority",
      fr: "Intersections & Priorité de Passage",
    },
    subtitle: {
      rw: "Gutanga umwanya iburyo, STOP, Tanga inzira, n'amasangano ya Rond-point.",
      en: "Right-hand yield, STOP signs, Give Way triangles, and roundabouts.",
      fr: "Priorité à droite, panneaux STOP, cédez-le-passage et ronds-points.",
    },
    accentColor: "#10B981",
  },
  {
    id: "pedestrians",
    number: 2,
    title: {
      rw: "Abanyamaguru n'Imirongo y'Imbwa (Zebra)",
      en: "Driver vs. Pedestrian & Zebra Crossings",
      fr: "Conducteurs, Piétons & Passages Cloutés",
    },
    subtitle: {
      rw: "Uburenganzira bw'umunyamaguru ku mirongo yera no mu gihe cyo gukata.",
      en: "Crosswalk priority, turning across pedestrian paths, and overtaking bans.",
      fr: "Priorité piétonne, virages sur passages protégés et interdiction de dépasser.",
    },
    accentColor: "#F59E0B",
  },
  {
    id: "controls_emergency",
    number: 3,
    title: {
      rw: "Abapolisi, Amatara n'Ibinyabiziga Byihutirwa",
      en: "Traffic Police, Lights & Emergency Vehicles",
      fr: "Police Routière, Feux & Véhicules d'Urgence",
    },
    subtitle: {
      rw: "Urutonde rw'amategeko: Umupolisi > Amatara > Ibyapa > Ibinyabiziga byihutirwa.",
      en: "Legal signal hierarchy: Police > Lights > Signs > Markings & Sirens.",
      fr: "Hiérarchie légale : Agents > Feux > Panneaux > Marquages & Urgences.",
    },
    accentColor: "#2563EB",
  },
];

export function normalizeScenarioLang(lang?: string | null): ScenarioLang {
  const lower = String(lang || "").toLowerCase().trim();
  if (lower === "english" || lower === "en") return "en";
  if (lower === "french" || lower === "français" || lower === "fr") return "fr";
  return "rw";
}

export const SCENARIO_PUZZLES: ScenarioPuzzle[] = [
  {
    id: "int-1-right-hand",
    chapter: "intersections",
    levelNumber: 1,
    globalIndex: 1,
    layout: "four_way",
    title: {
      rw: "Isangano ridafite ibyapa — Gutanga iburyo",
      en: "Uncontrolled 4-Way — Right-Hand Rule",
      fr: "Carrefour sans signalisation — Priorité à droite",
    },
    prompt: {
      rw: "Nta matara cyangwa ibyapa bihari. Kanda ibinyabiziga ukurikije uko bitambuka mbere.",
      en: "No signs or lights control this junction. Tap the cars in legal go-first order.",
      fr: "Aucun feu ni panneau ne régit ce carrefour. Touchez les véhicules dans l'ordre légal.",
    },
    validOrders: [["A", "B"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imodoka A (iva Iburasirazuba)",
          en: "Car A (from East)",
          fr: "Voiture A (de l'Est)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "sedan",
        color: "#2563EB",
        x: 330,
        y: 330,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka B (iva Amajyepfo)",
          en: "Car B (from South)",
          fr: "Voiture B (du Sud)",
        },
        wave: 2,
      },
    ],
    signs: [],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Itegeko rya Perezida N° 85/01 · Gutanga umwanya iburyo",
        en: "Art. 16 (Right-of-Way at Equal Intersections)",
        fr: "Art. 16 (Priorité à droite aux intersections)",
      },
      principle: {
        rw: "Mu isangano ridafite ibyapa cyangwa amatara, buri muyobozi agomba guha umwanya ikinyabiziga giturutse iburyo bwe.",
        en: "At any intersection without signs, lights, or police, every driver must yield to vehicles approaching from their right.",
        fr: "À toute intersection sans signalisation ni agent, tout conducteur doit céder le passage aux véhicules venant de sa droite.",
      },
      explanation: {
        rw: "Imodoka A ituruka iburyo bw'imodoka B (B ireba Amajyaruguru, iburyo bwayo ni Iburasirazuba). Ku ruhande rw'iburyo rwa A nta kinyabiziga kihari, bityo A itambuka mbere.",
        en: "Car A approaches from Car B's right-hand side. Car A's own right-hand lane (North) is completely clear, so Car A passes first, then Car B.",
        fr: "La voiture A arrive à la droite de la voiture B. La droite de A (Nord) est libre : A passe donc en premier, suivi de B.",
      },
      stepReasons: {
        A: {
          rw: "1. Iburyo bwa A hararimo ubusa — itambuka mbere.",
          en: "1st. Car A has a clear right-hand side — moves first.",
          fr: "1er. La droite de A est libre — passe en premier.",
        },
        B: {
          rw: "2. B itegereza ko A itambuka iburyo bwayo.",
          en: "2nd. Car B yields to Car A approaching from its right.",
          fr: "2e. B cède le passage à A venant de sa droite.",
        },
      },
    },
  },
  {
    id: "int-2-three-car-yield",
    chapter: "intersections",
    levelNumber: 2,
    globalIndex: 2,
    layout: "four_way",
    title: {
      rw: "Ibinyabiziga 3 mu isangano ridafite ibyapa",
      en: "Three Cars at Uncontrolled Junction",
      fr: "Trois véhicules sans signalisation",
    },
    prompt: {
      rw: "Hitamo urutonde nyarwo ibi binyabiziga bitatu bigenderamo mu isangano.",
      en: "Tap the three approaching vehicles in exact right-hand priority order.",
      fr: "Touchez les trois véhicules dans l'ordre exact de la priorité à droite.",
    },
    validOrders: [["A", "B", "C"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imodoka A (Iburasirazuba)",
          en: "Car A (East)",
          fr: "Voiture A (Est)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "bus",
        color: "#D97706",
        x: 330,
        y: 330,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Bisi B (Amajyepfo)",
          en: "Bus B (South)",
          fr: "Bus B (Sud)",
        },
        wave: 2,
      },
      {
        id: "C",
        badge: "C",
        kind: "moto",
        color: "#2563EB",
        x: 170,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Moto C (Iburengerazuba)",
          en: "Moto C (West)",
          fr: "Moto C (Ouest)",
        },
        wave: 3,
      },
    ],
    signs: [],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Itegeko rya Perezida N° 85/01 · Gutanga iburyo ku binyabiziga byinshi",
        en: "Art. 16 (Chain Right-of-Way Rule)",
        fr: "Art. 16 (Priorité à droite en chaîne)",
      },
      principle: {
        rw: "Mu isangano ridafite ibyapa, ikinyabiziga kidafite ikindi iburyo bwacyo gitambuka mbere kigafungurira ibindi.",
        en: "The driver with an empty right-hand approach moves first, unlocking each blocked driver in sequence.",
        fr: "Le conducteur dont la droite est libre passe en premier et débloque les autres dans l'ordre.",
      },
      explanation: {
        rw: "A nta kinyabiziga kiri iburyo bwayo (Amajyaruguru) bityo itambuka mbere. B irahita ibona iburyo hacyeye itambuke iya 2, hanyuma Moto C itambuka iya 3 nyuma yo guha umwanya B.",
        en: "North (A's right) is empty, so Car A goes 1st. Once A clears, Bus B's right is empty and goes 2nd. Moto C waits for B on its right and goes 3rd.",
        fr: "Le Nord (droite de A) est vide : A passe 1er. Puis B a la droite libre et passe 2e. Enfin Moto C cède à B et passe 3e.",
      },
      stepReasons: {
        A: {
          rw: "1. Iburyo bwa A harera — itangira urugendo.",
          en: "1st. Empty right approach — goes first.",
          fr: "1er. Droite libre — démarre en premier.",
        },
        B: {
          rw: "2. Iha umwanya A iburyo, ikabona kugenda.",
          en: "2nd. Yields to A on its right, then proceeds.",
          fr: "2e. Cède à A sur sa droite, puis passe.",
        },
        C: {
          rw: "3. Itegerezwa na B iburyo — itambuka nyuma.",
          en: "3rd. Must wait for B coming from South (its right).",
          fr: "3e. Attend B venant du Sud (sa droite).",
        },
      },
    },
  },
  {
    id: "int-3-stop-vs-priority",
    chapter: "intersections",
    levelNumber: 3,
    globalIndex: 3,
    layout: "four_way",
    title: {
      rw: "Umuhanda munini (Prioritaire) n'Icyapa STOP",
      en: "Priority Road vs. STOP Sign & Left Turn",
      fr: "Route prioritaire face au panneau STOP",
    },
    prompt: {
      rw: "Umuhanda w'iburyo-ibumoso ni umuhanda munini. Hitamo uko batambuka ukurikije ibyapa.",
      en: "The East-West road has Priority status; South faces a STOP sign. Tap the go-first order.",
      fr: "L'axe Est-Ouest est prioritaire ; le Sud a un panneau STOP. Indiquez l'ordre de passage.",
    },
    validOrders: [["A", "B", "C"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 168,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (ikomeza imbere)",
          en: "Car A (straight on Priority)",
          fr: "Voiture A (tout droit prioritaire)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "truck",
        color: "#2563EB",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "left",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 270, y: 225, angle: 90 },
          { x: 270, y: 365, angle: 90 },
        ],
        label: {
          rw: "Ikamyo B (ikata ibumoso)",
          en: "Truck B (turning left)",
          fr: "Camion B (tourne à gauche)",
        },
        wave: 2,
      },
      {
        id: "C",
        badge: "C",
        kind: "sedan",
        color: "#DC2626",
        x: 330,
        y: 330,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka C (kuri STOP)",
          en: "Car C (at STOP sign)",
          fr: "Voiture C (au panneau STOP)",
        },
        wave: 3,
      },
    ],
    signs: [
      {
        id: "s1",
        kind: "priority_road",
        x: 190,
        y: 296,
        label: {
          rw: "Umuhanda Munini",
          en: "Priority Road",
          fr: "Route prioritaire",
        },
      },
      {
        id: "s2",
        kind: "stop",
        x: 392,
        y: 305,
        label: {
          rw: "Hagarara (STOP)",
          en: "STOP",
          fr: "STOP",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ibyapa B1 (Tanga inzira) & B2a (STOP) + Gukata ibumoso",
        en: "Art. 16 & Sign B2a (STOP & Opposing Left-Turn Yield)",
        fr: "Art. 16 & Panneau B2a (STOP et virage à gauche)",
      },
      principle: {
        rw: "Ukata ibumoso aha umwanya uturuka imbere ukomeza; uhagaze kuri STOP atanga inzira ku banyura mu muhanda munini bose.",
        en: "Vehicles going straight on a priority road beat left-turners crossing their path; STOP signs yield to all priority traffic.",
        fr: "Un véhicule tournant à gauche cède au trafic venant en face ; le panneau STOP cède à toute la voie prioritaire.",
      },
      explanation: {
        rw: "A na B bari mu muhanda munini, ariko B igiye gukata ibumoso igomba gutegereza A ikomeza. C iri kuri STOP ihagarara ikareka abari mu muhanda munini bose (A na B) bakabanza gutambuka.",
        en: "Both A and B are on the priority road, so straight-moving Car A clears 1st before left-turning Truck B (2nd). Car C at the STOP sign comes to a full stop and yields to both (3rd).",
        fr: "A et B sont sur l'axe prioritaire : A allant tout droit passe 1er, puis le camion B tournant à gauche 2e. C au STOP cède aux deux et passe 3e.",
      },
      stepReasons: {
        A: {
          rw: "1. Ikomeza imbere mu muhanda munini.",
          en: "1st. Goes straight on the Priority Road.",
          fr: "1er. Continue tout droit sur la route prioritaire.",
        },
        B: {
          rw: "2. Iha umwanya A mbere yo gukata ibumoso.",
          en: "2nd. Yields to oncoming A before turning left.",
          fr: "2e. Cède à A en face avant de tourner à gauche.",
        },
        C: {
          rw: "3. Ihagarara kuri STOP kugeza umuhanda munini wose utambutse.",
          en: "3rd. Full stop at STOP sign until priority road clears.",
          fr: "3e. Marque l'arrêt au STOP jusqu'à voie libre.",
        },
      },
    },
  },
  {
    id: "int-4-t-junction-yield",
    chapter: "intersections",
    levelNumber: 4,
    globalIndex: 4,
    layout: "t_junction",
    title: {
      rw: "Isangano rya T — Icyapa Tanga Inzira",
      en: "T-Junction — Give Way & Left Turn",
      fr: "Carrefour en T — Cédez-le-passage",
    },
    prompt: {
      rw: "Umuhanda utambitse ni umuhanda munini, uw'amajyepfo ufite icyapa Tanga Inzira. Kanda urutonde nyarwo.",
      en: "Main road runs East-West; South branch has a Give Way sign. Order the three drivers.",
      fr: "La voie principale est Est-Ouest ; la branche Sud cède le passage. Classez les trois véhicules.",
    },
    validOrders: [["A", "B", "C"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 168,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (ikomeza imbere)",
          en: "Car A (straight)",
          fr: "Voiture A (tout droit)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "sedan",
        color: "#2563EB",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "left",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 270, y: 225, angle: 90 },
          { x: 270, y: 365, angle: 90 },
        ],
        label: {
          rw: "Imodoka B (ikata ibumoso)",
          en: "Car B (left into stem)",
          fr: "Voiture B (tourne à gauche)",
        },
        wave: 2,
      },
      {
        id: "C",
        badge: "C",
        kind: "moto",
        color: "#F59E0B",
        x: 330,
        y: 332,
        angle: -90,
        turnIntent: "right",
        exitPath: [
          { x: 330, y: 240, angle: -90 },
          { x: 375, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Moto C (kuri Tanga Inzira)",
          en: "Moto C (at Give Way)",
          fr: "Moto C (au cédez-le-passage)",
        },
        wave: 3,
      },
    ],
    signs: [
      {
        id: "s-priority",
        kind: "priority_road",
        x: 190,
        y: 296,
        label: {
          rw: "Umuhanda Munini",
          en: "Priority Road",
          fr: "Route prioritaire",
        },
      },
      {
        id: "s-giveway",
        kind: "give_way",
        x: 392,
        y: 305,
        label: {
          rw: "Tanga Inzira",
          en: "Give Way",
          fr: "Cédez le passage",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Icyapa B1 (Tanga inzira) & Amasangano ya T",
        en: "Sign B1 (Give Way) & Art. 16 (Minor Stem Yield)",
        fr: "Panneau B1 (Cédez-le-passage) & Art. 16",
      },
      principle: {
        rw: "Uwitambukira mu muhanda utambitse afite uburenganzira imbere y'uturuka mu gishami gifite icyapa Tanga Inzira.",
        en: "Traffic on the continuing main road has priority over vehicles entering from a yielding stem.",
        fr: "La voie continue reste prioritaire sur toute branche munie d'un cédez-le-passage.",
      },
      explanation: {
        rw: "A ikomeza imbere itambuka mbere. B ikata ibumoso mu gishami itegereza A igatambuka iya 2. Moto C yo ku cyapa Tanga Inzira itegereza abari mu muhanda munini bose ikabona gukata iburyo iya 3.",
        en: "Car A clears straight 1st. Car B yields only to straight A and turns 2nd. Moto C behind the Give Way triangle yields to main-road traffic and merges 3rd.",
        fr: "A continue tout droit en 1er. B cède à A et tourne à gauche en 2e. La moto C au cédez-le-passage attend que la voie principale se libère et passe 3e.",
      },
      stepReasons: {
        A: {
          rw: "1. Ikomeza mu muhanda munini nta nkomyi.",
          en: "1st. Continues straight on the main road.",
          fr: "1er. Continue tout droit sur l'axe principal.",
        },
        B: {
          rw: "2. Iguma mu muhanda munini, itegereza A gusa.",
          en: "2nd. On main road; yields only to straight oncoming A.",
          fr: "2e. Sur la voie principale, cède uniquement à A.",
        },
        C: {
          rw: "3. Iri ku gishami cy'icyapa Tanga Inzira — itegereza A na B.",
          en: "3rd. Entering from Give Way stem — yields to both.",
          fr: "3e. Débouche avec cédez-le-passage — attend A et B.",
        },
      },
    },
  },
  {
    id: "int-5-roundabout",
    chapter: "intersections",
    levelNumber: 5,
    globalIndex: 5,
    layout: "roundabout",
    title: {
      rw: "Isangano rya Rond-Point (Giratoire)",
      en: "Roundabout Circulation Priority",
      fr: "Priorité au Rond-Point (Giratoire)",
    },
    prompt: {
      rw: "Imodoka A iri imbere muri Rond-Point. Kanda uko ibinyabiziga byinjira bikanatambuka.",
      en: "Car A is already circulating inside the roundabout. Tap the exact go-first order.",
      fr: "La voiture A circule déjà dans le rond-point. Indiquez l'ordre légal de passage.",
    },
    validOrders: [["A", "B", "C"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 248,
        y: 264,
        angle: 35,
        turnIntent: "left",
        exitPath: [
          { x: 352, y: 260, angle: -40 },
          { x: 352, y: 158, angle: -135 },
          { x: 240, y: 175, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imodoka A (imbere muri Rond-Point)",
          en: "Car A (inside Roundabout)",
          fr: "Voiture A (dans l'anneau)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "sedan",
        color: "#2563EB",
        x: 330,
        y: 352,
        angle: -90,
        turnIntent: "left",
        exitPath: [
          { x: 358, y: 252, angle: -45 },
          { x: 348, y: 154, angle: -140 },
          { x: 270, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka B (yinjira Amajyepfo)",
          en: "Car B (South entry)",
          fr: "Voiture B (entrée Sud)",
        },
        wave: 2,
      },
      {
        id: "C",
        badge: "C",
        kind: "bus",
        color: "#D97706",
        x: 454,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 354, y: 160, angle: -135 },
          { x: 244, y: 165, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Bisi C (yinjira Iburasirazuba)",
          en: "Bus C (East entry)",
          fr: "Bus C (entrée Est)",
        },
        wave: 3,
      },
    ],
    signs: [
      {
        id: "s-rb-south",
        kind: "roundabout",
        x: 388,
        y: 328,
        label: {
          rw: "Rond-Point",
          en: "Roundabout",
          fr: "Sens giratoire",
        },
      },
      {
        id: "s-gw-east",
        kind: "give_way",
        x: 432,
        y: 126,
        label: {
          rw: "Tanga Inzira",
          en: "Yield to Ring",
          fr: "Cédez à l'anneau",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Itegeko rya Rond-Point n'Icyapa D1c + Tanga Inzira",
        en: "Art. 16 & Sign D1c (Roundabout Yield Rule)",
        fr: "Art. 16 & Panneau D1c (Priorité à l'anneau)",
      },
      principle: {
        rw: "Uwinjira muri Rond-Point agomba gutanga umwanya ku binyabiziga bisanzwe bizenguruka imbere muri Rond-Point (biturutse ibumoso).",
        en: "Vehicles entering a roundabout with yield markings must give way to traffic already circulating inside the ring.",
        fr: "Tout véhicule entrant dans un rond-point doit céder le passage à ceux qui y circulent déjà.",
      },
      explanation: {
        rw: "Imodoka A iri muri Rond-Point ikomeza mbere y'abinjira bose. A imaze guhita amajyepfo, B irinjira iya 2 ikanyura imbere y'iburasirazuba, bityo Bisi C ikabona kwinjira iya 3.",
        en: "Car A is already circulating inside the ring and holds priority (1st). Once A clears the South entry, Car B enters (2nd) and circulates past the East entry before Bus C enters (3rd).",
        fr: "La voiture A est déjà engagée dans l'anneau (1er). B entre ensuite par le Sud (2e) et passe devant l'entrée Est avant que le Bus C ne s'engage (3e).",
      },
      stepReasons: {
        A: {
          rw: "1. Isanzwe izenguruka muri Rond-Point — ifite uburenganzira.",
          en: "1st. Already circulating inside the roundabout ring.",
          fr: "1er. Déjà en circulation dans l'anneau.",
        },
        B: {
          rw: "2. Yinjira nyuma ya A, igakata hejuru imbere ya C.",
          en: "2nd. Yields to A, enters South, and travels past East entry.",
          fr: "2e. Cède à A, entre au Sud et longe l'entrée Est.",
        },
        C: {
          rw: "3. Itegerezwa na A na B mbere yo kwinjira.",
          en: "3rd. Yields at East entry until ring clears.",
          fr: "3e. Attend que l'anneau devant l'Est soit dégagé.",
        },
      },
    },
  },
  {
    id: "ped-1-zebra-crossing",
    chapter: "pedestrians",
    levelNumber: 1,
    globalIndex: 6,
    layout: "crosswalk_straight",
    title: {
      rw: "Umunyamaguru ku Mirongo y'Imbwa (Zebra)",
      en: "Pedestrian on Active Zebra Crosswalk",
      fr: "Piéton engagé sur le passage clouté",
    },
    prompt: {
      rw: "Umunyamaguru P arimo kwambuka ku mirongo yera. Kanda ugomba gutambuka mbere n'abakurikiraho.",
      en: "Pedestrian P is crossing on a marked zebra crosswalk. Tap the go-first sequence.",
      fr: "Le piéton P traverse sur un passage clouté. Touchez l'ordre légal de passage.",
    },
    validOrders: [["P", "A", "B"]],
    actors: [
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 300,
        y: 122,
        angle: 90,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 300, y: 210, angle: 90 },
          { x: 300, y: 318, angle: 90 },
        ],
        label: {
          rw: "Umunyamaguru P (yambuka)",
          en: "Pedestrian P (crossing)",
          fr: "Piéton P (traverse)",
        },
        wave: 1,
      },
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 205,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 240, angle: 0 },
          { x: 510, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (imbere)",
          en: "Car A (front vehicle)",
          fr: "Voiture A (devant)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "moto",
        color: "#2563EB",
        x: 112,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 260, y: 240, angle: 0 },
          { x: 460, y: 240, angle: 0 },
        ],
        label: {
          rw: "Moto B (inyuma ya A)",
          en: "Moto B (behind Car A)",
          fr: "Moto B (derrière A)",
        },
        wave: 3,
      },
    ],
    crosswalks: [
      { x: 274, y: 150, width: 52, height: 120, orientation: "vertical" },
    ],
    signs: [
      {
        id: "s-ped-1",
        kind: "pedestrian_crossing",
        x: 248,
        y: 298,
        label: {
          rw: "Abanyamaguru",
          en: "Pedestrian Crossing",
          fr: "Passage piétons",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 48 (Uburenganzira bw'Abanyamaguru)",
        en: "Art. 48 (Pedestrian Priority at Crosswalks)",
        fr: "Art. 48 (Priorité aux passages pour piétons)",
      },
      principle: {
        rw: "Umuyobozi wese agomba guhagarara akareka umunyamaguru winjiye cyangwa ugiye kwinjira ku mirongo yera akabanza kwambuka.",
        en: "Every driver must slow down and stop completely when a pedestrian is on or visibly entering a marked crosswalk.",
        fr: "Tout conducteur doit s'arrêter pour laisser traverser le piéton engagé sur un passage clouté.",
      },
      explanation: {
        rw: "Umunyamaguru P yambuka mbere y'ibinyabiziga byose. Nyuma yo guhagarara imbere y'imirongo yera, imodoka A iragenda iya 2, moto B ikaza iya 3.",
        en: "Pedestrian P crosses safely 1st. Once P reaches the opposite curb, stopped Car A resumes 2nd and Moto B follows 3rd.",
        fr: "Le piéton P traverse en 1er. Une fois le passage libéré, la voiture A repart en 2e, suivie de la moto B en 3e.",
      },
      stepReasons: {
        P: {
          rw: "1. Afite uburenganzira busesuye ku mirongo y'abanyamaguru.",
          en: "1st. Full legal priority on the zebra crosswalk.",
          fr: "1er. Priorité absolue sur le passage clouté.",
        },
        A: {
          rw: "2. Ihagarara ikareka P akambuka, igakomeza nyuma.",
          en: "2nd. Yields to P, then continues along the lane.",
          fr: "2e. S'arrête pour P, puis repart.",
        },
        B: {
          rw: "3. Ikurikira imodoka A nyuma yo kwambuka kwa P.",
          en: "3rd. Follows behind A once crossing is clear.",
          fr: "3e. Suit A une fois la traversée achevée.",
        },
      },
    },
  },
  {
    id: "ped-2-turning-across",
    chapter: "pedestrians",
    levelNumber: 2,
    globalIndex: 7,
    layout: "t_junction",
    title: {
      rw: "Gukata ukambuka ahari abanyamaguru",
      en: "Turning Left Across a Crosswalk",
      fr: "Virage à gauche sur un passage piéton",
    },
    prompt: {
      rw: "Umuhanda mukuru urakomeje, ariko P arambuka mu gishami B agiye gukatiramo. Hitamo uko batambuka.",
      en: "Car A drives straight; Truck B turns left across Pedestrian P's crosswalk. Tap the order.",
      fr: "A va tout droit ; B tourne à gauche sur le passage de P. Touchez l'ordre exact.",
    },
    validOrders: [["A", "P", "B"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 166,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (ikomeza imbere)",
          en: "Car A (straight)",
          fr: "Voiture A (tout droit)",
        },
        wave: 1,
      },
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 222,
        y: 300,
        angle: 0,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 300, y: 300, angle: 0 },
          { x: 378, y: 300, angle: 0 },
        ],
        label: {
          rw: "Umunyamaguru P (ku gishami)",
          en: "Pedestrian P (South crossing)",
          fr: "Piéton P (branche Sud)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "truck",
        color: "#2563EB",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "left",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 270, y: 225, angle: 90 },
          { x: 270, y: 370, angle: 90 },
        ],
        label: {
          rw: "Ikamyo B (ikata ibumoso)",
          en: "Truck B (turning left)",
          fr: "Camion B (tourne à gauche)",
        },
        wave: 3,
      },
    ],
    crosswalks: [
      { x: 240, y: 278, width: 120, height: 44, orientation: "horizontal" },
    ],
    signs: [
      {
        id: "s-ped-turn",
        kind: "pedestrian_crossing",
        x: 205,
        y: 342,
        label: {
          rw: "Abanyamaguru",
          en: "Crosswalk",
          fr: "Passage piétons",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 48 & ya 20 (Gukata mu isangano ufite abanyamaguru)",
        en: "Art. 20 & Art. 48 (Yielding to Pedestrians When Turning)",
        fr: "Art. 20 & Art. 48 (Priorité piétonne lors d'un virage)",
      },
      principle: {
        rw: "Ukata mu muhanda w'undi agomba gutanga umwanya ku banyamaguru bambuka uwo muhanda yinjiramo.",
        en: "Any driver turning into another road must yield to pedestrians crossing that street, even after opposing traffic passes.",
        fr: "Tout conducteur changeant de direction doit céder le passage aux piétons qui traversent la chaussée abordée.",
      },
      explanation: {
        rw: "Imodoka A ikomeza imbere ntiyambukira P — iragenda iya 1. Ikamyo B igiye gukata ibumoso igomba guha umwanya A ikongeraho guhagararira Umunyamaguru P (uwa 2) mbere yo gukata (iya 3).",
        en: "Straight Car A never intersects the South crosswalk (1st). Turning Truck B must yield both to straight Car A and to Pedestrian P crossing the street it enters (P 2nd, B 3rd).",
        fr: "A va tout droit sans couper le passage piéton (1er). B qui tourne à gauche cède à A et doit laisser passer le piéton P (2e) avant de s'engager (3e).",
      },
      stepReasons: {
        A: {
          rw: "1. Ikomeza mu muhanda wayo itambukira P.",
          en: "1st. Clears straight without crossing P.",
          fr: "1er. Passe tout droit sans couper P.",
        },
        P: {
          rw: "2. Afite uburenganzira imbere y'ikinyabiziga gikata.",
          en: "2nd. Protected against vehicles turning into the street.",
          fr: "2e. Prioritaire face au véhicule qui tourne.",
        },
        B: {
          rw: "3. Itanga umwanya kuri A no kuri P mbere yo gukata.",
          en: "3rd. Yields to both A and P before completing the turn.",
          fr: "3e. Cède à A puis à P avant de tourner.",
        },
      },
    },
  },
  {
    id: "ped-3-right-turn-zebra",
    chapter: "pedestrians",
    levelNumber: 3,
    globalIndex: 8,
    layout: "four_way",
    title: {
      rw: "Gukata Iburyo ku Mirongo y'Abanyamaguru",
      en: "Right-Turning Car vs. Crosswalk Pedestrian",
      fr: "Virage à droite face à un piéton",
    },
    prompt: {
      rw: "Moto A igiye gukata iburyo hejuru y'imirongo ya P; ikamyo B irayikurikiye ikomeza imbere. Kanda urutonde.",
      en: "Moto A turns right over P's crosswalk; Truck B follows behind in the lane. Tap the order.",
      fr: "La moto A tourne à droite sur le passage de P ; le camion B suit derrière. Indiquez l'ordre.",
    },
    validOrders: [["P", "A", "B"]],
    actors: [
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 392,
        y: 122,
        angle: 90,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 392, y: 210, angle: 90 },
          { x: 392, y: 302, angle: 90 },
        ],
        label: {
          rw: "Umunyamaguru P",
          en: "Pedestrian P",
          fr: "Piéton P",
        },
        wave: 1,
      },
      {
        id: "A",
        badge: "A",
        kind: "moto",
        color: "#059669",
        x: 330,
        y: 306,
        angle: -90,
        turnIntent: "right",
        exitPath: [
          { x: 330, y: 240, angle: -90 },
          { x: 392, y: 240, angle: 0 },
          { x: 500, y: 240, angle: 0 },
        ],
        label: {
          rw: "Moto A (ikata iburyo)",
          en: "Moto A (turning right)",
          fr: "Moto A (tourne à droite)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "truck",
        color: "#2563EB",
        x: 330,
        y: 374,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Ikamyo B (inyuma ya A)",
          en: "Truck B (behind Moto A)",
          fr: "Camion B (derrière Moto A)",
        },
        wave: 3,
      },
    ],
    crosswalks: [
      { x: 368, y: 150, width: 46, height: 120, orientation: "vertical" },
    ],
    signs: [
      {
        id: "s-ped-rt",
        kind: "pedestrian_crossing",
        x: 392,
        y: 94,
        label: {
          rw: "Abanyamaguru",
          en: "Pedestrian Crossing",
          fr: "Passage piétons",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 20 & ya 48 (Gutanga umwanya ku banyamaguru)",
        en: "Art. 20 & Art. 48 (Pedestrians Beat Turning Traffic)",
        fr: "Art. 20 & Art. 48 (Priorité piétonne au virage à droite)",
      },
      principle: {
        rw: "Ikinyabiziga gikata iburyo kigomba guhagarara kikareka umunyamaguru akambuka imirongo yera mbere y'uko gikata.",
        en: "Turning right never grants priority over pedestrians crossing the destination leg; vehicles behind must wait safely.",
        fr: "Tourner à droite ne donne jamais priorité sur les piétons traversant la rue abordée.",
      },
      explanation: {
        rw: "P yambuka imirongo yera iya 1. Moto A ikata iburyo irareka P agatambuka ikabona gukata iya 2, naho ikamyo B iri inyuma ya A mu murongo umwe igakomeza iya 3.",
        en: "Pedestrian P crosses 1st. Moto A pauses before the East crosswalk and turns right 2nd, clearing the lane for Truck B behind it (3rd).",
        fr: "Le piéton P traverse en 1er. Moto A cède à P puis tourne à droite en 2e, libérant la voie pour le camion B (3e).",
      },
      stepReasons: {
        P: {
          rw: "1. Arambuka ku mirongo yera mbere y'uwikata.",
          en: "1st. Crosses the zebra crossing before turning Moto A.",
          fr: "1er. Traverse sur le passage avant le virage de A.",
        },
        A: {
          rw: "2. Ihagarara ikareka P mbere yo gukata iburyo.",
          en: "2nd. Waits for P to clear before turning right.",
          fr: "2e. Laisse passer P avant de tourner à droite.",
        },
        B: {
          rw: "3. Ituma A irangiza gukata ikabona gukomeza.",
          en: "3rd. Moves forward safely after Moto A clears.",
          fr: "3e. Avance une fois que la moto A a dégagé.",
        },
      },
    },
  },
  {
    id: "ped-4-no-overtaking-zebra",
    chapter: "pedestrians",
    levelNumber: 4,
    globalIndex: 9,
    layout: "crosswalk_straight",
    title: {
      rw: "Kunyura ku kindi kinyabiziga hafi y'imirongo yera",
      en: "Stopped Car at Crosswalk — Overtaking Ban",
      fr: "Interdiction de dépasser au passage piéton",
    },
    prompt: {
      rw: "Ikamyo A yahagaze imbere y'imirongo yera ngo P yambuke; B iri mu murongo w'ibumoso. Kanda urutonde nyarwo.",
      en: "Truck A stopped at the zebra crossing for P; Car B approaches in the adjacent lane. Tap the order.",
      fr: "Le camion A est arrêté au passage pour P ; B arrive sur la voie de gauche. Indiquez l'ordre.",
    },
    validOrders: [["P", "A", "B"]],
    actors: [
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 310,
        y: 298,
        angle: -90,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 310, y: 205, angle: -90 },
          { x: 310, y: 112, angle: -90 },
        ],
        label: {
          rw: "Umunyamaguru P",
          en: "Pedestrian P",
          fr: "Piéton P",
        },
        wave: 1,
      },
      {
        id: "A",
        badge: "A",
        kind: "truck",
        color: "#059669",
        x: 214,
        y: 244,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 350, y: 244, angle: 0 },
          { x: 510, y: 244, angle: 0 },
        ],
        label: {
          rw: "Ikamyo A (yahagaze)",
          en: "Truck A (stopped for P)",
          fr: "Camion A (arrêté pour P)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "sedan",
        color: "#DC2626",
        x: 158,
        y: 190,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 190, angle: 0 },
          { x: 498, y: 190, angle: 0 },
        ],
        label: {
          rw: "Imodoka B (umurongo wa kabiri)",
          en: "Car B (adjacent lane)",
          fr: "Voiture B (voie parallèle)",
        },
        wave: 3,
      },
    ],
    crosswalks: [
      { x: 284, y: 150, width: 52, height: 120, orientation: "vertical" },
    ],
    signs: [
      {
        id: "s-ped-overtake",
        kind: "pedestrian_crossing",
        x: 256,
        y: 298,
        label: {
          rw: "Ntunyureho",
          en: "No Passing at Crosswalk",
          fr: "Défense de dépasser",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 23 & ya 48 (Kunyura ku wundi ku mirongo yera birabujijwe)",
        en: "Art. 23 & Art. 48 (Ban on Overtaking at Zebra Crossings)",
        fr: "Art. 23 & Art. 48 (Dépassement interdit au passage clouté)",
      },
      principle: {
        rw: "Birabujijwe kunyura ku kinyabiziga cyahagaze cyangwa cyagabanyije umuvuduko imbere y'imirongo y'abanyamaguru.",
        en: "Drivers must NEVER overtake or speed past a vehicle that has slowed or stopped at a pedestrian crossing—a hidden pedestrian may step across.",
        fr: "Il est strictement interdit de dépasser un véhicule arrêté devant un passage pour piétons.",
      },
      explanation: {
        rw: "Ikamyo A yahagaze iri guhisha P uturuka imbere yayo. Imodoka B nayo igomba guhagarara ikareka P akambuka iya 1, ikamyo A igahaguruka iya 2, hanyuma B ikabona kugenda iya 3.",
        en: "Truck A screens Pedestrian P from Car B's view. Car B must stop alongside rather than overtaking, letting P cross 1st, Truck A resume 2nd, and B proceed 3rd.",
        fr: "Le camion A masque le piéton P. La voiture B doit s'arrêter sans dépasser pour laisser P traverser en 1er, suivi de A (2e) puis B (3e).",
      },
      stepReasons: {
        P: {
          rw: "1. Arambuka imirongo yera imbere y'amakamyo yombi.",
          en: "1st. Crosses safely in front of both stopped lanes.",
          fr: "1er. Traverse devant les deux voies arrêtées.",
        },
        A: {
          rw: "2. Ihaguruka nyuma yo kwambuka kwa P.",
          en: "2nd. Resumes once P steps onto the far curb.",
          fr: "2e. Redémarre dès que P a terminé.",
        },
        B: {
          rw: "3. Yirinze kunyura kuri A — ikomeza nyuma.",
          en: "3rd. Waited safely without overtaking Truck A.",
          fr: "3e. Attend sans dépasser le camion A.",
        },
      },
    },
  },
  {
    id: "ped-5-priority-road-pedestrian",
    chapter: "pedestrians",
    levelNumber: 5,
    globalIndex: 10,
    layout: "four_way",
    title: {
      rw: "Umuhanda Munini vs. Umunyamaguru",
      en: "Priority Road Still Yields to Crosswalk",
      fr: "Route prioritaire face au passage piétons",
    },
    prompt: {
      rw: "Imodoka A iri mu muhanda munini ariko P arambuka ku mirongo yera. B iri kuri Tanga Inzira. Kanda urutonde.",
      en: "Car A has Priority Road signs, P crosses the crosswalk ahead of A, and Bus B has Give Way. Order all 3.",
      fr: "A est sur route prioritaire mais P traverse devant lui ; le bus B cède le passage. Classez les 3.",
    },
    validOrders: [["P", "A", "B"]],
    actors: [
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 222,
        y: 288,
        angle: -90,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 222, y: 205, angle: -90 },
          { x: 222, y: 120, angle: -90 },
        ],
        label: {
          rw: "Umunyamaguru P",
          en: "Pedestrian P",
          fr: "Piéton P",
        },
        wave: 1,
      },
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 132,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 500, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (umuhanda munini)",
          en: "Car A (Priority Road)",
          fr: "Voiture A (route prioritaire)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "bus",
        color: "#2563EB",
        x: 330,
        y: 338,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Bisi B (Tanga Inzira)",
          en: "Bus B (Give Way)",
          fr: "Bus B (Cédez le passage)",
        },
        wave: 3,
      },
    ],
    crosswalks: [
      { x: 198, y: 150, width: 46, height: 120, orientation: "vertical" },
    ],
    signs: [
      {
        id: "s-prio-ped",
        kind: "priority_road",
        x: 148,
        y: 298,
        label: {
          rw: "Umuhanda Munini",
          en: "Priority Road",
          fr: "Route prioritaire",
        },
      },
      {
        id: "s-gw-ped",
        kind: "give_way",
        x: 392,
        y: 306,
        label: {
          rw: "Tanga Inzira",
          en: "Give Way",
          fr: "Cédez le passage",
        },
      },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 48 & Icyapa B3 (Umunyamaguru aruta umuhanda munini)",
        en: "Art. 48 (Crosswalk Priority Overrides Priority Road Status)",
        fr: "Art. 48 (Passage piéton prioritaire sur voie prioritaire)",
      },
      principle: {
        rw: "Kuba uri mu muhanda munini ntibikuraho uburenganzira bw'umunyamaguru wambukira ku mirongo yera.",
        en: "Priority Road status only governs vehicle-to-vehicle right-of-way; drivers must still stop for pedestrians on a zebra crossing.",
        fr: "Être sur une route prioritaire ne dispense jamais de laisser passer les piétons engagés.",
      },
      explanation: {
        rw: "Nubwo A iri mu muhanda munini, igomba guhagararira P ku mirongo yera (1st). Nyuma yo kwambuka kwa P, A iratambuka mu muhanda munini (2nd), hanyuma Bisi B yo kuri Tanga Inzira igakurikiraho (3rd).",
        en: "Despite Priority Road status, Car A stops for Pedestrian P on the crosswalk (1st). Car A then clears the main road (2nd) ahead of Bus B at the Give Way triangle (3rd).",
        fr: "Même sur voie prioritaire, A laisse traverser P (1er), puis passe avant le bus B arrêté au cédez-le-passage (2e puis 3e).",
      },
      stepReasons: {
        P: {
          rw: "1. Arambuka mbere kuri Zebra kabone n'iyo haba hari umuhanda munini.",
          en: "1st. Zebra crossing priority applies even on Priority Roads.",
          fr: "1er. Prioritaire même face à une route prioritaire.",
        },
        A: {
          rw: "2. Yubahiriza P, ikabona gutambuka imbere ya B.",
          en: "2nd. Yields to P, then uses Priority Road right over B.",
          fr: "2e. Cède à P, puis passe devant B.",
        },
        B: {
          rw: "3. Itanga inzira ku muhanda munini wa A.",
          en: "3rd. Yields to main road traffic behind Give Way sign.",
          fr: "3e. Cède le passage à l'axe principal.",
        },
      },
    },
  },
  {
    id: "ctrl-1-police-vs-light",
    chapter: "controls_emergency",
    levelNumber: 1,
    globalIndex: 11,
    layout: "four_way",
    title: {
      rw: "Umupolisi w'Umuhanda vs. Amatara y'Icyatsi",
      en: "Traffic Police Overrides Green Light",
      fr: "L'agent de police prime sur le feu vert",
    },
    prompt: {
      rw: "Itara ry'icyatsi rireba A, ariko Umupolisi arahagarika A agaha inzira B. Kanda ugomba gutambuka mbere.",
      en: "Car A has a Green light, but the Traffic Police officer signals East-West Car B to go. Tap the order.",
      fr: "La voiture A a le feu vert, mais l'agent autorise B (Est-Ouest) et arrête A. Touchez l'ordre légal.",
    },
    validOrders: [["B", "A"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 330,
        y: 334,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka A (Itara ry'icyatsi, yahagaritswe n'Umupolisi)",
          en: "Car A (Green Light, Police Halt)",
          fr: "Voiture A (Feu vert, arrêt par agent)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "sedan",
        color: "#2563EB",
        x: 432,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imodoka B (Ihawe inzira n'Umupolisi)",
          en: "Car B (Cleared by Police)",
          fr: "Voiture B (Autorisée par l'agent)",
        },
        wave: 1,
      },
    ],
    signs: [],
    lights: [
      { id: "tl-s", x: 382, y: 294, state: "green", facesDirection: "south" },
      { id: "tl-e", x: 396, y: 128, state: "red", facesDirection: "east" },
    ],
    police: {
      x: 300,
      y: 210,
      allowAxis: "east_west",
      gestureText: {
        rw: "Umupolisi aha inzira Iburasirazuba–Iburengerazuba",
        en: "Police clearing East-West",
        fr: "Agent libérant Est-Ouest",
      },
    },
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 5 (Urutonde rw'Amategeko: Umupolisi aruta Amatara)",
        en: "Art. 5 & Art. 6 (Legal Signal Hierarchy: Police > Traffic Lights)",
        fr: "Art. 5 & Art. 6 (Hiérarchie : Agent > Feux tricolores)",
      },
      principle: {
        rw: "Ibimenyetso by'umupolisi w'umuhanda biruta amatara y'umuhanda, ibyapa n'imirongo yo hasi.",
        en: "Commands of an authorized traffic police officer take absolute precedence over traffic lights, road signs, and markings.",
        fr: "Les injonctions des agents qualifiés priment toujours sur les feux lumineux, panneaux et marquages.",
      },
      explanation: {
        rw: "Nubwo B ifite itara ritukura, ibimenyetso by'umupolisi bihagarika A (icyatsi) bigaha B inzira mbere (1st). A itegereza amabwiriza mashya ikabona kugenda (2nd).",
        en: "Even though Car A sees a Green light and Car B sees Red, Police gestures override traffic signals: Car B proceeds 1st while Car A stops and waits 2nd.",
        fr: "Bien que B ait le feu rouge et A le feu vert, l'ordre de l'agent prévaut : B passe 1er et A s'arrête pour passer 2e.",
      },
      stepReasons: {
        B: {
          rw: "1. Umupolisi yamuhaye ikimenyetso cyo gutambuka (kiruta itara ritukura).",
          en: "1st. Directed forward by Traffic Police (overrides red light).",
          fr: "1er. Autorisé par l'agent (prime sur le feu rouge).",
        },
        A: {
          rw: "2. Ihagarara ku itara ry'icyatsi kubera amabwiriza y'umupolisi.",
          en: "2nd. Halts despite Green light on Police officer command.",
          fr: "2e. S'arrête malgré le feu vert sur ordre de l'agent.",
        },
      },
    },
  },
  {
    id: "ctrl-2-lights-vs-stop",
    chapter: "controls_emergency",
    levelNumber: 2,
    globalIndex: 12,
    layout: "four_way",
    title: {
      rw: "Amatara y'Icyatsi vs. Icyapa cya STOP",
      en: "Green Light Overrides Mounted STOP Sign",
      fr: "Le feu vert annule le panneau STOP",
    },
    prompt: {
      rw: "Itara ry'icyatsi riraka kuri A n'ubwo hari icyapa STOP ku nkingi; B iri ku itara ritukura. Kanda urutonde.",
      en: "Car A has a Green light with a backup STOP sign on the pole; Car B has Red. Tap the order.",
      fr: "A a le feu vert avec un panneau STOP en secours ; B a le feu rouge. Indiquez l'ordre.",
    },
    validOrders: [["A", "B"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 330,
        y: 334,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka A (Itara ry'Icyatsi + STOP)",
          en: "Car A (Green Light + STOP)",
          fr: "Voiture A (Feu vert + STOP)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "truck",
        color: "#DC2626",
        x: 168,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Ikamyo B (Itara Ritukura)",
          en: "Truck B (Red Light)",
          fr: "Camion B (Feu rouge)",
        },
        wave: 2,
      },
    ],
    signs: [
      {
        id: "s-stop-light",
        kind: "stop",
        x: 390,
        y: 325,
        label: {
          rw: "STOP (igihe amatara yazimye)",
          en: "STOP (backup)",
          fr: "STOP (secours)",
        },
      },
    ],
    lights: [
      { id: "tl-s2", x: 390, y: 286, state: "green", facesDirection: "south" },
      { id: "tl-w2", x: 194, y: 294, state: "red", facesDirection: "west" },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 5 (Amatara y'Umuhanda aruta Ibyapa)",
        en: "Art. 5 & Art. 103 (Traffic Lights Override Road Signs)",
        fr: "Art. 5 & Art. 103 (Les feux priment sur les panneaux)",
      },
      principle: {
        rw: "Iyo amatara y'umuhanda akora, atwara umwanya w'ibyapa biri ku nkingi (STOP / Tanga inzira bikora gusa amatara yazimye).",
        en: "Working traffic lights override STOP and Give Way signs placed on the same approach; backup signs only apply when signals are off or blinking amber.",
        fr: "Lorsque les feux fonctionnent normalement, leurs indications annulent les panneaux de priorité associés.",
      },
      explanation: {
        rw: "Itara ry'icyatsi riha A uburenganzira bwo gutambuka idahagaze kuri STOP (1st). Ikamyo B itegereza ko itara ritukura rihinduka (2nd).",
        en: "Because the signal is active Green, Car A proceeds straight without stopping at the backup STOP sign (1st), while Truck B stops for Red (2nd).",
        fr: "Le feu vert étant actif, A passe directement sans s'arrêter au STOP de secours (1er), et B attend au feu rouge (2e).",
      },
      stepReasons: {
        A: {
          rw: "1. Amatara akora aruta STOP — ikomeza ku cyatsi.",
          en: "1st. Active Green light cancels backup STOP sign.",
          fr: "1er. Feu vert actif annule le panneau STOP.",
        },
        B: {
          rw: "2. Ihagarara ku itara ritukura kugeza rifungutse.",
          en: "2nd. Must wait for Red signal to turn Green.",
          fr: "2e. Doit attendre au feu rouge.",
        },
      },
    },
  },
  {
    id: "ctrl-3-police-left-turn",
    chapter: "controls_emergency",
    levelNumber: 3,
    globalIndex: 13,
    layout: "four_way",
    title: {
      rw: "Amabwiriza y'Umupolisi n'Ukata Ibumoso",
      en: "Police Clearing Two-Way Axis + Left Turn",
      fr: "Agent ouvrant un axe & virage à gauche",
    },
    prompt: {
      rw: "Umupolisi afunguye umuhanda w'iburyo-ibumoso (A na B) agafunga C. Kanda uko batambuka uko ari 3.",
      en: "Police open the East-West axis (A straight, B turning left) while holding C. Tap the exact order.",
      fr: "L'agent ouvre l'axe Est-Ouest (A tout droit, B tourne à gauche) et bloque C. Classez les 3.",
    },
    validOrders: [["A", "B", "C"]],
    actors: [
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 168,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Imodoka A (ikomeza imbere)",
          en: "Car A (East-West straight)",
          fr: "Voiture A (tout droit)",
        },
        wave: 1,
      },
      {
        id: "B",
        badge: "B",
        kind: "bus",
        color: "#2563EB",
        x: 428,
        y: 180,
        angle: 180,
        turnIntent: "left",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 270, y: 225, angle: 90 },
          { x: 270, y: 365, angle: 90 },
        ],
        label: {
          rw: "Bisi B (ikata ibumoso)",
          en: "Bus B (turning left)",
          fr: "Bus B (tourne à gauche)",
        },
        wave: 2,
      },
      {
        id: "C",
        badge: "C",
        kind: "sedan",
        color: "#DC2626",
        x: 330,
        y: 334,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 210, angle: -90 },
          { x: 330, y: 55, angle: -90 },
        ],
        label: {
          rw: "Imodoka C (yahagaritswe)",
          en: "Car C (held by Police)",
          fr: "Voiture C (retenue par l'agent)",
        },
        wave: 3,
      },
    ],
    signs: [],
    police: {
      x: 300,
      y: 210,
      allowAxis: "east_west",
      gestureText: {
        rw: "Umupolisi afunguye A–B, ahagaritse C",
        en: "East-West Go · North-South Stop",
        fr: "Est-Ouest ouvert · Nord-Sud arrêté",
      },
    },
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 6 & ya 20 (Amabwiriza y'Umupolisi + Gukata ibumoso)",
        en: "Art. 6 & Art. 20 (Police Axis + Left-Turn Yield Rule)",
        fr: "Art. 6 & Art. 20 (Axe ouvert par l'agent & virage à gauche)",
      },
      principle: {
        rw: "N'ubwo umupolisi afunguye icyerekezo kimwe, ukata ibumoso akomeza gutanga umwanya ku uturuka imbere akomeza.",
        en: "Even when cleared by a Police officer's open-axis signal, a left-turning vehicle must still yield to oncoming straight traffic before turning.",
        fr: "Même sur un axe ouvert par un agent, celui qui tourne à gauche cède d'abord au trafic venant en face.",
      },
      explanation: {
        rw: "Umupolisi yahaye inzira umuhanda w'iburyo-ibumoso. A ikomeza imbere itambuka iya 1; Bisi B ikata ibumoso ireka A igatambuka ikabona gukata iya 2; C yahagaritswe n'umupolisi itegereza icyiciro gikurikiyeho iya 3.",
        en: "Police clear East-West: Car A going straight clears 1st, Bus B yields to straight A and turns left 2nd, and held Car C moves only on the next phase (3rd).",
        fr: "L'agent libère Est-Ouest : A passe tout droit (1er), le bus B cède à A et tourne à gauche (2e), et C attend l'ouverture Sud-Nord (3e).",
      },
      stepReasons: {
        A: {
          rw: "1. Ikomeza imbere mu cyerekezo cyafunguwe n'umupolisi.",
          en: "1st. Goes straight on the Police-cleared axis.",
          fr: "1er. Va tout droit sur l'axe ouvert.",
        },
        B: {
          rw: "2. Iha umwanya A ikabona gukata ibumoso.",
          en: "2nd. Yields to oncoming A before turning left.",
          fr: "2e. Cède à A avant de tourner à gauche.",
        },
        C: {
          rw: "3. Ihagaze ku mabwiriza y'umupolisi kugeza afunguye.",
          en: "3rd. Stopped by Police until North-South opens.",
          fr: "3e. Retenue par l'agent jusqu'au prochain signal.",
        },
      },
    },
  },
  {
    id: "ctrl-4-ambulance-siren",
    chapter: "controls_emergency",
    levelNumber: 4,
    globalIndex: 14,
    layout: "four_way",
    title: {
      rw: "Imbangukiragutabara (Ambulance) Yaka Imatara & Ijwi",
      en: "Active Emergency Ambulance vs. Green Light",
      fr: "Ambulance prioritaire avec sirène face au feu vert",
    },
    prompt: {
      rw: "Ambulance E yaka amatara n'ijwi ryihutirwa, n'ubwo itara rya A ari icyatsi. Kanda uko batambuka.",
      en: "Ambulance E approaches with active siren & flashing beacons while A has a Green light. Tap the order.",
      fr: "L'ambulance E arrive sirène et gyrophare allumés tandis que A a le feu vert. Touchez l'ordre.",
    },
    validOrders: [["E", "A", "B"]],
    actors: [
      {
        id: "E",
        badge: "E",
        kind: "ambulance",
        color: "#DC2626",
        x: 438,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 100, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imbangukiragutabara E (Yihutirwa)",
          en: "Ambulance E (Siren + Beacon)",
          fr: "Ambulance E (Sirène + Gyrophare)",
        },
        wave: 1,
      },
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 330,
        y: 314,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 205, angle: -90 },
          { x: 330, y: 52, angle: -90 },
        ],
        label: {
          rw: "Imodoka A (Itara ry'icyatsi)",
          en: "Car A (Green Light)",
          fr: "Voiture A (Feu vert)",
        },
        wave: 2,
      },
      {
        id: "B",
        badge: "B",
        kind: "moto",
        color: "#2563EB",
        x: 330,
        y: 378,
        angle: -90,
        turnIntent: "straight",
        exitPath: [
          { x: 330, y: 215, angle: -90 },
          { x: 330, y: 78, angle: -90 },
        ],
        label: {
          rw: "Moto B (Inyuma ya A)",
          en: "Moto B (behind A)",
          fr: "Moto B (derrière A)",
        },
        wave: 3,
      },
    ],
    signs: [],
    lights: [
      { id: "tl-s4", x: 392, y: 294, state: "green", facesDirection: "south" },
      { id: "tl-e4", x: 398, y: 126, state: "red", facesDirection: "east" },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002",
      article: {
        rw: "Ingingo ya 38 (Ibinyabiziga Byihutirwa Bifite Inzogera n'Itara)",
        en: "Art. 38 (Priority Vehicles with Active Audible & Visual Signals)",
        fr: "Art. 38 (Véhicules prioritaires avec avertisseurs actifs)",
      },
      principle: {
        rw: "Umuyobozi wese agomba guha inzira ako kanya imbangukiragutabara, kizimyamwoto cyangwa polisi bifite amatara n'inzogera bikora.",
        en: "All road users—even those facing a Green light—must immediately yield and clear the way for emergency vehicles operating sirens and flashing beacons.",
        fr: "Tout usager, même au feu vert, doit céder immédiatement le passage à un véhicule d'urgence utilisant sirène et gyrophare.",
      },
      explanation: {
        rw: "Ambulance E ifite itara rihindagurika n'ijwi ritabaza itambuka iya 1 kabone n'iyo haba hari itara ry'icyatsi kuri A. Imodoka A igakomeza iya 2, Moto B ikaza iya 3.",
        en: "Ambulance E clears the intersection 1st using its active emergency authorization. Once E passes, Car A proceeds on Green (2nd) followed by Moto B (3rd).",
        fr: "L'ambulance E passe en 1er grâce à ses signaux d'urgence actifs. Car A repart ensuite au feu vert (2e), suivie de la moto B (3e).",
      },
      stepReasons: {
        E: {
          rw: "1. Ikinyabiziga cyihutirwa gifite itara n'ijwi — gitambuka mbere.",
          en: "1st. Active siren & beacon grants immediate right-of-way.",
          fr: "1er. Sirène et gyrophare actifs — priorité absolue.",
        },
        A: {
          rw: "2. Ihagarara ku cyatsi ikareka E igatambuka, igakomeza.",
          en: "2nd. Yields on Green until Ambulance E clears.",
          fr: "2e. Cède malgré le feu vert jusqu'au passage de E.",
        },
        B: {
          rw: "3. Ikurikira A mu mucyo w'icyatsi nyuma ya E.",
          en: "3rd. Follows A safely once junction is clear.",
          fr: "3e. Suit A une fois le carrefour dégagé.",
        },
      },
    },
  },
  {
    id: "ctrl-5-kigali-master",
    chapter: "controls_emergency",
    levelNumber: 5,
    globalIndex: 15,
    layout: "four_way",
    title: {
      rw: "Ikizamini Gikuru — Kigali Junction Master",
      en: "Master Hierarchy — Ambulance, Crosswalk, Green & Red",
      fr: "Défi Final — Ambulance, Piéton, Feu vert & Feu rouge",
    },
    prompt: {
      rw: "Huza amategeko yose ya Gazeti: Ambulance E, Umunyamaguru P, Imodoka A ikata ibumoso ku cyatsi, na B ku itara ritukura.",
      en: "Apply every Gazette priority tier: Emergency E, Pedestrian P on West crosswalk, Green left-turning A, and Red-light Truck B.",
      fr: "Appliquez toute la hiérarchie : Urgence E, Piéton P sur le passage Ouest, A tournant au vert et B au rouge.",
    },
    validOrders: [["E", "P", "A", "B"]],
    actors: [
      {
        id: "E",
        badge: "E",
        kind: "ambulance",
        color: "#DC2626",
        x: 438,
        y: 180,
        angle: 180,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 180, angle: 180 },
          { x: 100, y: 180, angle: 180 },
        ],
        label: {
          rw: "Ambulance E (Yihutirwa)",
          en: "Ambulance E (Siren)",
          fr: "Ambulance E (Urgence)",
        },
        wave: 1,
      },
      {
        id: "P",
        badge: "P",
        kind: "pedestrian",
        color: "#F59E0B",
        x: 205,
        y: 122,
        angle: 90,
        turnIntent: "crosswalk",
        exitPath: [
          { x: 205, y: 210, angle: 90 },
          { x: 205, y: 302, angle: 90 },
        ],
        label: {
          rw: "Umunyamaguru P (Uburenganzira)",
          en: "Pedestrian P (West Crosswalk)",
          fr: "Piéton P (Passage Ouest)",
        },
        wave: 2,
      },
      {
        id: "A",
        badge: "A",
        kind: "sedan",
        color: "#059669",
        x: 330,
        y: 334,
        angle: -90,
        turnIntent: "left",
        exitPath: [
          { x: 330, y: 190, angle: -90 },
          { x: 278, y: 180, angle: 180 },
          { x: 110, y: 180, angle: 180 },
        ],
        label: {
          rw: "Imodoka A (Itara ry'Icyatsi, ikata ibumoso)",
          en: "Car A (Green, turning left)",
          fr: "Voiture A (Vert, tourne à gauche)",
        },
        wave: 3,
      },
      {
        id: "B",
        badge: "B",
        kind: "truck",
        color: "#2563EB",
        x: 132,
        y: 240,
        angle: 0,
        turnIntent: "straight",
        exitPath: [
          { x: 300, y: 240, angle: 0 },
          { x: 495, y: 240, angle: 0 },
        ],
        label: {
          rw: "Ikamyo B (Itara Ritukura)",
          en: "Truck B (Red Light)",
          fr: "Camion B (Feu rouge)",
        },
        wave: 4,
      },
    ],
    crosswalks: [
      { x: 182, y: 150, width: 46, height: 120, orientation: "vertical" },
    ],
    signs: [
      {
        id: "s-ped-master",
        kind: "pedestrian_crossing",
        x: 205,
        y: 94,
        label: {
          rw: "Abanyamaguru",
          en: "Crosswalk",
          fr: "Passage piétons",
        },
      },
    ],
    lights: [
      { id: "tl-s5", x: 392, y: 294, state: "green", facesDirection: "south" },
      { id: "tl-w5", x: 154, y: 294, state: "red", facesDirection: "west" },
    ],
    citation: {
      decree: "Presidential Decree N° 85/01 of 02/09/2002 & Order N° 25/01",
      article: {
        rw: "Ingingo ya 5, ya 20, ya 38 n'iya 48 (Amategeko Yose Hamwe)",
        en: "Articles 5, 20, 38 & 48 (Complete Gazette Hierarchy)",
        fr: "Articles 5, 20, 38 & 48 (Hiérarchie complète du Code)",
      },
      principle: {
        rw: "Ikinyabiziga cyihutirwa kibanza byose; umunyamaguru ku mirongo yera aruta imodoka ikata ku itara ry'icyatsi; itara ritukura ryo ritegereza nyuma.",
        en: "Active emergency vehicles hold highest urgency; pedestrians on crosswalks beat turning vehicles on a green phase; red-light approaches wait last.",
        fr: "Les véhicules d'urgence priment sur tout ; les piétons sur passage clouté priment sur les véhicules qui tournent au vert ; le feu rouge passe en dernier.",
      },
      explanation: {
        rw: "1. Ambulance E yihutirwa iratambuka mbere. 2. Umunyamaguru P yambuka imirongo y'iburengerazuba imbere y'imodoka ikata. 3. Imodoka A ikata ibumoso ku itara ry'icyatsi. 4. Ikamyo B itegereza itara ryayo ryera.",
        en: "1st: Ambulance E clears with siren active. 2nd: Pedestrian P crosses the West zebra crosswalk before turning traffic. 3rd: Car A turns left on its Green light. 4th: Truck B waits behind the Red light.",
        fr: "1er : Ambulance E sous sirène. 2e : Piéton P avant la voiture qui tourne. 3e : Voiture A tourne à gauche au feu vert. 4e : Camion B attend au feu rouge.",
      },
      stepReasons: {
        E: {
          rw: "1. Imbangukiragutabara yihutirwa iruta abandi bose.",
          en: "1st. Active siren & flashing beacon holds top priority.",
          fr: "1er. Sirène et gyrophare actifs — priorité absolue.",
        },
        P: {
          rw: "2. Yambuka imirongo yera imbere y'imodoka A ikata.",
          en: "2nd. Crosswalk protects P from turning Car A.",
          fr: "2e. Le passage protège P face au virage de A.",
        },
        A: {
          rw: "3. Itara ry'icyatsi riyiha uburenganzira nyuma ya E na P.",
          en: "3rd. Turns left on Green after yielding to E and P.",
          fr: "3e. Tourne à gauche au vert après E et P.",
        },
        B: {
          rw: "4. Ihagarara ku itara ritukura kugeza rifungutse.",
          en: "4th. Waits at Red light until next green phase.",
          fr: "4e. Patiente au feu rouge jusqu'au prochain cycle.",
        },
      },
    },
  },
];
