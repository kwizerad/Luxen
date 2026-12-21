import type {
  RotaCategory,
  RotaDifficulty,
  RotaGlossaryTerm,
  RotaLanguage,
  RotaOptionLetter,
  RotaQuestionSearchItem,
} from "./types";

interface LocalizedQuestion {
  id: string;
  category: Exclude<RotaCategory, "all">;
  difficulty: Exclude<RotaDifficulty, "all">;
  svgSignId?: string | null;
  correctAnswer: RotaOptionLetter;
  prompt: Record<RotaLanguage, string>;
  options: Record<RotaLanguage, [string, string, string, string]>;
  explanation: Record<RotaLanguage, string>;
}

const FALLBACK_BANK: LocalizedQuestion[] = [
  // Road Signs (6)
  {
    id: "rota-sign-stop",
    category: "road_signs",
    difficulty: "easy",
    svgSignId: "stop",
    correctAnswer: "A",
    prompt: {
      en: "What must a driver do at this octagonal red sign?",
      rw: "Umushoferi agomba gukora iki abonye iki cyapa gifite impande umunani zitukura?",
      fr: "Que doit faire un conducteur devant ce panneau octogonal rouge ?",
    },
    options: {
      en: [
        "Come to a complete stop and yield before proceeding",
        "Slow down slightly without stopping if empty",
        "Increase speed to clear the junction",
        "Sound the horn and keep moving",
      ],
      rw: [
        "Guhagarara burundu akabanza kureba ko nta binyabiziga biza",
        "Kugabanya umuvuduko gusa atahagaze",
        "Kongera umuvuduko akihuta",
        "Kuvuza ihoni agakomeza",
      ],
      fr: [
        "Marquer un arrêt complet et céder le passage",
        "Ralentir légèrement sans s'arrêter",
        "Accélérer pour dégager le carrefour",
        "Klaxonner et continuer",
      ],
    },
    explanation: {
      en: "A STOP sign always requires a full stop behind the stop line before giving way to cross traffic.",
      rw: "Icyapa cya STOP gisaba guhagarara burundu mbere y'umurongo wo guhagarara no gutanga inzira.",
      fr: "Le panneau STOP impose toujours un arrêt complet avant de céder le passage.",
    },
  },
  {
    id: "rota-sign-yield",
    category: "road_signs",
    difficulty: "easy",
    svgSignId: "yield",
    correctAnswer: "B",
    prompt: {
      en: "Identify the meaning of this inverted red-bordered triangle sign.",
      rw: "Iki cyapa cya mpandeshatu ireba hasi gisobanura iki?",
      fr: "Que signifie ce panneau triangulaire pointé vers le bas ?",
    },
    options: {
      en: [
        "No entry for all vehicles",
        "Give way to traffic on the main road",
        "Priority road ahead",
        "Two-way traffic warning",
      ],
      rw: [
        "Birabujijwe kwinjira",
        "Tanga inzira ku binyabiziga biri mu muhanda munini",
        "Umuhanda ufite uburenganzira bwo gutambuka mbere",
        "Umuhanda w'ibice bibiri",
      ],
      fr: [
        "Sens interdit à tous véhicules",
        "Céder le passage aux usagers de la voie prioritaire",
        "Route prioritaire",
        "Circulation dans les deux sens",
      ],
    },
    explanation: {
      en: "The yield sign obliges you to slow down and give right of way, stopping only if necessary.",
      rw: "Icyapa cyo gutanga inzira gisaba kugabanya umuvuduko ugahagarara gusa niba ari ngombwa.",
      fr: "Le panneau céder le passage impose de ralentir et de laisser passer les véhicules prioritaires.",
    },
  },
  {
    id: "rota-sign-no-overtake",
    category: "road_signs",
    difficulty: "medium",
    svgSignId: "no_overtaking",
    correctAnswer: "C",
    prompt: {
      en: "What does this circular sign displaying a red car next to a black car prohibit?",
      rw: "Iki cyapa cyerekana imodoka itukura n'iyirabura kibuza iki?",
      fr: "Qu'interdit ce panneau rond montrant une voiture rouge à côté d'une noire ?",
    },
    options: {
      en: [
        "Parking on the left side",
        "Driving faster than 60 km/h",
        "Overtaking motor vehicles other than two-wheelers without sidecar",
        "Entering with heavy trucks",
      ],
      rw: [
        "Guparika ibumoso",
        "Kurenza 60 km/h",
        "Kunyuranaho ku binyabiziga bya moteri",
        "Kwinjira kw'amakamyo manini",
      ],
      fr: [
        "Le stationnement à gauche",
        "Dépasser 60 km/h",
        "Dépasser des véhicules à moteur",
        "L'accès aux poids lourds",
      ],
    },
    explanation: {
      en: "This prohibitory sign forbids overtaking moving motor vehicles until the end-of-restriction sign.",
      rw: "Iki cyapa kibuza kunyura ku bindi binyabiziga kugeza ku cyapa kirangiza iryo buza.",
      fr: "Ce panneau interdit de dépasser les véhicules à moteur jusqu'à la fin de l'interdiction.",
    },
  },
  {
    id: "rota-sign-no-entry",
    category: "road_signs",
    difficulty: "easy",
    svgSignId: "no_entry",
    correctAnswer: "A",
    prompt: {
      en: "You see this solid red circle with a white horizontal bar. What does it mean?",
      rw: "Ubonye iki cyapa gitukura kirimo akarongo k'umweru gatambitse. Gisobanura iki?",
      fr: "Vous voyez ce disque rouge barré de blanc. Que signifie-t-il ?",
    },
    options: {
      en: [
        "No entry for all vehicles",
        "Road closed only to motorcycles",
        "One-way parking zone",
        "Stop for inspection",
      ],
      rw: [
        "Birabujijwe kwinjira ku binyabiziga byose",
        "Birabujijwe kuri moto gusa",
        "Aho baparika mu cyerekezo kimwe",
        "Hagarara ugenzurwe",
      ],
      fr: [
        "Sens interdit à tout véhicule",
        "Interdit aux motos uniquement",
        "Zone de stationnement à sens unique",
        "Arrêt contrôle",
      ],
    },
    explanation: {
      en: "No vehicle may enter past a No Entry sign because oncoming one-way traffic may be approaching.",
      rw: "Nta kinyabiziga cyemerewe kwinjira kirenze icyapa cya sens interdit.",
      fr: "Aucun véhicule ne doit franchir un sens interdit car la circulation vient en sens inverse.",
    },
  },
  {
    id: "rota-sign-pedestrian",
    category: "road_signs",
    difficulty: "medium",
    svgSignId: "pedestrian",
    correctAnswer: "D",
    prompt: {
      en: "How should you respond when approaching this sign?",
      rw: "Wifata ute wegera iki cyapa cy'abanyamaguru?",
      fr: "Comment devez-vous réagir à l'approche de ce panneau ?",
    },
    options: {
      en: [
        "Accelerate so pedestrians wait",
        "Flash headlights continuously",
        "Change to the left lane immediately",
        "Slow down and be ready to yield to crossing pedestrians",
      ],
      rw: [
        "Ongeramo umuvuduko ngo abanyamaguru bagutegereze",
        "Cana amatara maremare",
        "Hindura ukore ibumoso",
        "Gabanya umuvuduko witegure gutanga inzira ku banyamaguru",
      ],
      fr: [
        "Accélérer pour passer avant les piétons",
        "Faire des appels de phares",
        "Se déporter immédiatement à gauche",
        "Ralentir et se préparer à céder le passage aux piétons",
      ],
    },
    explanation: {
      en: "Drivers must reduce speed near pedestrian crossings and stop safely whenever pedestrians cross or wait to cross.",
      rw: "Umushoferi agomba kugabanya umuvuduko yegereye aho abanyamaguru bambukira akabaha inzira.",
      fr: "Il faut ralentir près des passages piétons et laisser traverser en sécurité.",
    },
  },
  {
    id: "rota-sign-roundabout",
    category: "road_signs",
    difficulty: "hard",
    svgSignId: "roundabout",
    correctAnswer: "B",
    prompt: {
      en: "What rule applies immediately upon reaching this blue circular arrows sign?",
      rw: "Ni irihe tegeko rikurikizwa ugeze kuri iki cyapa cy'ubururu cy'isangano?",
      fr: "Quelle règle s'applique à ce panneau bleu de rond-point ?",
    },
    options: {
      en: [
        "Turn left against the arrow flow",
        "Proceed counter-clockwise and yield to vehicles already inside",
        "Always stop before entering even when clear",
        "Only buses may enter the inner lane",
      ],
      rw: [
        "Kata ibumoso uvuguruje imyambi",
        "Genda ukurikije imyambi kandi utange inzira ku bari mu isangano",
        "Hagarara burundu buri gihe n'iyo nta modoka irimo",
        "Amabisi gusa niyo yinjira imbere",
      ],
      fr: [
        "Tourner à gauche à contresens",
        "Circuler dans le sens des flèches et céder aux véhicules engagés",
        "S'arrêter toujours même si la voie est libre",
        "Réservé aux bus",
      ],
    },
    explanation: {
      en: "This mandatory roundabout sign directs vehicles along the circular flow while yielding to traffic inside.",
      rw: "Iri tegeko risaba gukurikira icyerekezo cy'imyambi kandi ugaha inzira ibinyabiziga birimo.",
      fr: "Ce panneau impose le sens giratoire et de céder le passage aux usagers déjà engagés.",
    },
  },

  // Right of Way (6)
  {
    id: "rota-row-emergency",
    category: "right_of_way",
    difficulty: "easy",
    svgSignId: null,
    correctAnswer: "B",
    prompt: {
      en: "An ambulance approaches behind you with sirens and flashing lights. What must you do?",
      rw: "Ambilansi ije inyuma yawe ivuza induru inakubita amatara. Ukora iki?",
      fr: "Une ambulance arrive derrière vous avec sirène et gyrophare. Que faites-vous ?",
    },
    options: {
      en: [
        "Keep your speed steady in the middle lane",
        "Move safely to the right side and yield immediately",
        "Stop instantly in the center of the road",
        "Turn on hazard lights and accelerate",
      ],
      rw: [
        "Komeza mu gihande cyo hagati",
        "Egama iburyo mu mutekano uyihe inzira",
        "Hagarara ako kanya hagati mu muhanda",
        "Cana amatara y'ibyago wihute",
      ],
      fr: [
        "Rester au milieu à vitesse constante",
        "Se ranger prudemment à droite pour céder le passage",
        "S'arrêter brusquement au milieu de la chaussée",
        "Mettre les feux de détresse et accélérer",
      ],
    },
    explanation: {
      en: "Emergency vehicles using audible and visual signals always have absolute right of way.",
      rw: "Ibinyabiziga by'ubutabazi bikoresha amajwi n'amatara bifite uburenganzira busesuye bwo gutambuka mbere.",
      fr: "Les véhicules d'urgence avec signaux sonores et lumineux sont toujours prioritaires.",
    },
  },
  {
    id: "rota-row-equal-junction",
    category: "right_of_way",
    difficulty: "medium",
    svgSignId: null,
    correctAnswer: "A",
    prompt: {
      en: "At an unmarked intersection of equal roads in Rwanda, which vehicle has priority?",
      rw: "Mu isangano ry'imihanda ingana ritagira ibyapa, ni ikihe kinyabiziga gitambuka mbere?",
      fr: "À une intersection sans signalisation de routes égales, qui a la priorité ?",
    },
    options: {
      en: [
        "The vehicle approaching from your right",
        "The vehicle approaching from your left",
        "The larger or heavier vehicle",
        "The vehicle traveling fastest",
      ],
      rw: [
        "Ikinyabiziga kiguturutse iburyo",
        "Ikinyabiziga kiguturutse ibumoso",
        "Ikinyabiziga kinini cyangwa kiremereye",
        "Ikinyabiziga kirusha ibindi umuvuduko",
      ],
      fr: [
        "Le véhicule venant de votre droite",
        "Le véhicule venant de votre gauche",
        "Le véhicule le plus grand",
        "Le véhicule le plus rapide",
      ],
    },
    explanation: {
      en: "Where no signs or lights regulate an equal intersection, the right-hand priority rule applies.",
      rw: "Iyo nta byapa cyangwa amatara bihari, itegeko ryo gutanga inzira ku muturutse iburyo niryo rikurikizwa.",
      fr: "En l'absence de signalisation, la règle de priorité à droite s'applique.",
    },
  },
  {
    id: "rota-row-pedestrian-turn",
    category: "right_of_way",
    difficulty: "medium",
    svgSignId: "pedestrian",
    correctAnswer: "C",
    prompt: {
      en: "When turning at a green light where a pedestrian is crossing your target street, who goes first?",
      rw: "Iyo ukata ku itara ry'icyatsi ariko umunyamaguru arimo kwambuka umuhanda ujyamo, ni nde utambuka mbere?",
      fr: "En tournant au feu vert alors qu'un piéton traverse la rue visée, qui passe en premier ?",
    },
    options: {
      en: [
        "You, because your light is green",
        "Whichever honks first",
        "The pedestrian crossing the road",
        "Only cyclists have to yield",
      ],
      rw: [
        "Wowe, kuko itara ryawe ari icyatsi",
        "Uvuza ihoni mbere",
        "Umunyamaguru urimo kwambuka umuhanda",
        "Amagare gusa niyo ahagarara",
      ],
      fr: [
        "Vous, car votre feu est vert",
        "Celui qui klaxonne en premier",
        "Le piéton qui traverse la chaussée",
        "Seulement les cyclistes doivent céder",
      ],
    },
    explanation: {
      en: "A turning driver must always yield to pedestrians legally crossing the intersecting roadway.",
      rw: "Umushoferi ukata agomba buri gihe gutanga inzira ku banyamaguru bambuka umuhanda ajyamo.",
      fr: "Tout conducteur qui tourne doit céder le passage aux piétons engagés régulièrement.",
    },
  },
  {
    id: "rota-row-steep-hill",
    category: "right_of_way",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "B",
    prompt: {
      en: "On a narrow mountain road where two cars cannot pass simultaneously, which vehicle normally yields?",
      rw: "Mu muhanda ufunze w'ahazamuka aho imodoka ebyiri zitabasha kubisikana, ni iyihe itanga inzira?",
      fr: "Sur une route étroite en pente où le croisement est impossible, qui doit céder ?",
    },
    options: {
      en: [
        "The vehicle climbing uphill",
        "The vehicle traveling downhill (easier to stop and reverse)",
        "The vehicle with fewer passengers",
        "The red vehicle",
      ],
      rw: [
        "Ikinyabiziga kirimo kuzamuka",
        "Ikinyabiziga kirimo kumanuka",
        "Ikinyabiziga gifite abagenzi bake",
        "Ikinyabiziga gitukura",
      ],
      fr: [
        "Le véhicule qui monte",
        "Le véhicule qui descend",
        "Le véhicule ayant moins de passagers",
        "Le véhicule rouge",
      ],
    },
    explanation: {
      en: "Descending vehicles should generally give way to ascending ones because restarting uphill is harder.",
      rw: "Muri rusange ikinyabiziga kimanuka gitanga inzira ku kizamuka kuko guhaguruka ahazamuka bigora.",
      fr: "Le véhicule qui descend cède généralement au véhicule qui monte.",
    },
  },
  {
    id: "rota-row-police",
    category: "right_of_way",
    difficulty: "easy",
    svgSignId: null,
    correctAnswer: "D",
    prompt: {
      en: "A traffic police officer waves you through even though the traffic light is red. What takes priority?",
      rw: "Umupolisi wo mu muhanda aguhaye ikimenyetso cyo gutambuka kandi itara ritukura. Ukurikiza iki?",
      fr: "Un agent de police vous fait signe d'avancer malgré le feu rouge. Qu'est-ce qui prime ?",
    },
    options: {
      en: [
        "Always obey the red light",
        "Wait for the light to turn yellow",
        "Follow the painted arrows only",
        "Obey the police officer's signals immediately",
      ],
      rw: [
        "Gukurikiza itara ritukura buri gihe",
        "Gutegereza itara ry'umuhondo",
        "Gukurikiza imyambi iri hasi gusa",
        "Gukurikiza ibimenyetso by'umupolisi uyobora ibinyabiziga",
      ],
      fr: [
        "Toujours respecter le feu rouge",
        "Attendre le feu jaune",
        "Suivre uniquement le marquage au sol",
        "Obéir aux indications de l'agent de police",
      ],
    },
    explanation: {
      en: "Authorized traffic police instructions override traffic lights, road signs, and pavement markings.",
      rw: "Amabwiriza y'abapolisi bayobora umuhanda aruta amatara, ibyapa n'imirongo iri hasi.",
      fr: "Les ordres des agents réglant la circulation priment sur les feux et panneaux.",
    },
  },
  {
    id: "rota-row-dirt-to-tarmac",
    category: "right_of_way",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "A",
    prompt: {
      en: "When exiting an unpaved dirt track onto a paved main road without signs, who has priority?",
      rw: "Iyo uva mu muhanda w'igitaka winjira mu wa kaburimbo nta byapa bihari, ni nde utambuka mbere?",
      fr: "En quittant une piste en terre pour rejoindre une route goudronnée, qui a la priorité ?",
    },
    options: {
      en: [
        "Traffic already moving on the paved road",
        "The vehicle exiting the dirt track",
        "Whichever is coming from the right even on the dirt track",
        "Vehicles sounding their horn",
      ],
      rw: [
        "Ibinyabiziga biri mu muhanda wa kaburimbo",
        "Ikinyabiziga kiva mu muhanda w'igitaka",
        "Umuturutse iburyo n'iyo yaba ava mu gitaka",
        "Uvuza ihoni mbere",
      ],
      fr: [
        "Les véhicules déjà sur la route goudronnée",
        "Le véhicule sortant de la piste",
        "Celui venant de la droite même sur la piste",
        "Celui qui klaxonne",
      ],
    },
    explanation: {
      en: "Drivers leaving a dirt track, driveway, or parking lot must yield to traffic on the paved road.",
      rw: "Ibinyabiziga biva mu muhanda w'igitaka cyangwa mu gikari bigomba gutanga inzira ku biri mu wa kaburimbo.",
      fr: "Sortir d'une piste ou d'un parking oblige à céder le passage aux usagers de la chaussée principale.",
    },
  },

  // Speed Limits (6)
  {
    id: "rota-speed-urban",
    category: "speed_limits",
    difficulty: "easy",
    svgSignId: "speed_50",
    correctAnswer: "B",
    prompt: {
      en: "Unless another sign specifies otherwise, what is the standard speed limit in built-up urban areas?",
      rw: "Niba nta kindi cyapa cyerekana ubundi buryo, ni uwuhe muvuduko ntarengwa mu mujyi cyangwa mu nsisiro?",
      fr: "Sauf panneau contraire, quelle est la limitation générale en agglomération ?",
    },
    options: {
      en: ["30 km/h", "50 km/h", "70 km/h", "80 km/h"],
      rw: ["30 km/h", "50 km/h", "70 km/h", "80 km/h"],
      fr: ["30 km/h", "50 km/h", "70 km/h", "80 km/h"],
    },
    explanation: {
      en: "Standard built-up urban roads have a maximum speed limit of 50 km/h unless posted lower.",
      rw: "Mu duce tw'imijyi n'insisiro umuvuduko ntarengwa usanzwe ni 50 km/h.",
      fr: "La limite standard en zone urbaine est de 50 km/h sauf indication inférieure.",
    },
  },
  {
    id: "rota-speed-school",
    category: "speed_limits",
    difficulty: "easy",
    svgSignId: "speed_30",
    correctAnswer: "A",
    prompt: {
      en: "Near schools or heavily populated pedestrian zones, what speed limit is commonly posted?",
      rw: "Hafi y'amashuri cyangwa ahantu hari abanyamaguru benshi, ni uwuhe muvuduko ushyirwaho kenshi?",
      fr: "Près d'une école ou d'une zone piétonne dense, quelle limite est souvent affichée ?",
    },
    options: {
      en: ["30 km/h or lower", "60 km/h", "80 km/h", "100 km/h"],
      rw: ["30 km/h cyangwa munsi yayo", "60 km/h", "80 km/h", "100 km/h"],
      fr: ["30 km/h ou moins", "60 km/h", "80 km/h", "100 km/h"],
    },
    explanation: {
      en: "Lower limits such as 30 km/h greatly shorten braking distance and improve survival if a child steps out.",
      rw: "Umuvuduko muke wa 30 km/h ugabanya intera yo guhagarara ukarinda abana n'abanyamaguru.",
      fr: "Limiter la vitesse à 30 km/h réduit fortement la distance d'arrêt devant les écoles.",
    },
  },
  {
    id: "rota-speed-rain",
    category: "speed_limits",
    difficulty: "medium",
    svgSignId: "slippery",
    correctAnswer: "C",
    prompt: {
      en: "In heavy rain reducing visibility and tire grip, how should you adjust your speed?",
      rw: "Mu mvura nyinshi igabanya kureba no gufata k'amapine, uhindura umuvuduko ute?",
      fr: "Sous une forte pluie réduisant adhérence et visibilité, comment adapter votre vitesse ?",
    },
    options: {
      en: [
        "Drive exactly at the posted maximum limit",
        "Speed up to leave the wet area faster",
        "Reduce speed well below the posted limit and increase following distance",
        "Turn off headlights and follow closer",
      ],
      rw: [
        "Kugendera ku muvuduko ntarengwa wose wanditse",
        "Kwihuta kugira ngo uve mu mvura vuba",
        "Kugabanya umuvuduko ukongera n'intera igutandukanya n'imodoka y'imbere",
        "Kuzimya amatara ukegera imodoka y'imbere",
      ],
      fr: [
        "Rester exactement à la limite maximale affichée",
        "Accélérer pour sortir plus vite de la pluie",
        "Ralentir sous la limite et augmenter la distance de sécurité",
        "Éteindre les phares et se rapprocher",
      ],
    },
    explanation: {
      en: "Wet roads increase stopping distance dramatically; legal limits apply only under favorable conditions.",
      rw: "Umuhanda utose utuma intera yo guhagarara yiyongera cyane; gabanya umuvuduko buri gihe.",
      fr: "La chaussée mouillée allonge la distance de freinage ; la limite maximale n'est valable que par beau temps.",
    },
  },
  {
    id: "rota-speed-distance",
    category: "speed_limits",
    difficulty: "medium",
    svgSignId: null,
    correctAnswer: "B",
    prompt: {
      en: "What happens to your braking distance if you double your driving speed?",
      rw: "Intera yo guhagarara imera ite iyo ukubye kabiri umuvuduko wawe?",
      fr: "Que devient la distance de freinage si vous doublez votre vitesse ?",
    },
    options: {
      en: [
        "It stays roughly the same",
        "It becomes about four times longer",
        "It doubles by two times only",
        "It decreases slightly",
      ],
      rw: [
        "Iguma uko yari iri",
        "Yiyongera hafi inshuro enye (4x)",
        "Yikuba kabiri gusa (2x)",
        "Iragabanuka gato",
      ],
      fr: [
        "Elle reste identique",
        "Elle est environ quatre fois plus longue",
        "Elle double simplement",
        "Elle diminue légèrement",
      ],
    },
    explanation: {
      en: "Kinetic energy increases with the square of speed, so doubling speed quadruples braking distance.",
      rw: "Imbaraga z'umuvuduko zikuba na kare, bityo gukuba kabiri umuvuduko bikuba kane intera yo guhagarara.",
      fr: "L'énergie cinétique varie avec le carré de la vitesse : doubler la vitesse quadruple la distance de freinage.",
    },
  },
  {
    id: "rota-speed-fog",
    category: "speed_limits",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "D",
    prompt: {
      en: "When visibility drops below 50 meters due to thick fog, what speed rule applies?",
      rw: "Iyo igihu gituma utareba neza kurenza metero 50, ni iri tegeko ry'umuvuduko rikurikizwa?",
      fr: "Lorsque le brouillard réduit la visibilité à moins de 50 m, quelle règle s'applique ?",
    },
    options: {
      en: [
        "Keep cruising at 80 km/h",
        "Use high-beam headlights only",
        "Follow the taillights of the car ahead closely",
        "Drive slow enough to stop safely within the clear distance ahead (50 km/h max)",
      ],
      rw: [
        "Komeza ku muvuduko wa 80 km/h",
        "Koresha amatara maremare gusa",
        "Kurikira hafi amatara y'inyuma y'imodoka y'imbere",
        "Genda buhoro ku buryo wahagarara mu ntera ubona (ntarenge 50 km/h)",
      ],
      fr: [
        "Maintenir 80 km/h",
        "Utiliser uniquement les feux de route",
        "Suivre de près les feux du véhicule devant",
        "Adapter la vitesse pour s'arrêter dans le champ visible (max 50 km/h)",
      ],
    },
    explanation: {
      en: "Drivers must always be able to stop within the distance they can clearly see ahead.",
      rw: "Umushoferi agomba guhora abasha guhagarara mu ntera abona neza imbere ye.",
      fr: "Un conducteur doit toujours pouvoir s'arrêter dans la distance de visibilité dégagée.",
    },
  },
  {
    id: "rota-speed-heavy-vehicle",
    category: "speed_limits",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "C",
    prompt: {
      en: "Why are heavy cargo trucks restricted to lower highway speed limits than passenger cars?",
      rw: "Kuki amakamyo manini ategekwa umuvuduko muto kurusha imodoka zisanzwe?",
      fr: "Pourquoi les poids lourds ont-ils des limites de vitesse plus basses que les voitures ?",
    },
    options: {
      en: [
        "To save paint on their tires",
        "Because they have fewer mirrors",
        "Greater mass causes much longer stopping distances and harsher impact energy",
        "They are only allowed to drive at night",
      ],
      rw: [
        "Kugira ngo amapine atangirika ibara",
        "Kuko agira indorerwamo nke",
        "Uburemere bwinshi bitera intera ndende yo guhagarara n'imbaraga nyinshi mu mpanuka",
        "Yemerewe kugenda nijoro gusa",
      ],
      fr: [
        "Pour préserver la peinture",
        "Parce qu'ils ont moins de rétroviseurs",
        "Leur masse allonge fortement les distances d'arrêt et aggrave les chocs",
        "Ils ne circulent que la nuit",
      ],
    },
    explanation: {
      en: "Heavy mass severely increases braking demand, tire heat, and crash severity on downhill stretches.",
      rw: "Uburemere bwinshi bwongera intera yo guhagarara n'ubukana bw'impanuka cyane ahama-nuka.",
      fr: "Une masse élevée augmente considérablement la distance de freinage et la gravité d'impact.",
    },
  },

  // Intersections (6)
  {
    id: "rota-int-solid-line",
    category: "intersections",
    difficulty: "easy",
    svgSignId: null,
    correctAnswer: "B",
    prompt: {
      en: "What does a continuous solid white line at the approach to an intersection mean?",
      rw: "Umurongo wera udacikaguritse wegereye isangano usobanura iki?",
      fr: "Que signifie une ligne blanche continue à l'approche d'une intersection ?",
    },
    options: {
      en: [
        "Change lanes freely to get ahead",
        "Do not cross the line to overtake or change lanes",
        "Parking allowed beside the curb",
        "U-turn permitted",
      ],
      rw: [
        "Hindura umurongo mu mutuzo",
        "Ntukawurenge ngo unyure ku bandi cyangwa uhindure umurongo",
        "Guparika biremewe",
        "Gukata ugahindukira biremewe",
      ],
      fr: [
        "Changer de voie librement",
        "Interdiction de franchir la ligne pour dépasser ou changer de voie",
        "Stationnement autorisé",
        "Demi-tour autorisé",
      ],
    },
    explanation: {
      en: "Solid lane lines near intersections forbid overtaking and lane switching to prevent side collisions.",
      rw: "Imirongo idacikaguritse hafi y'amasangano ibuza kunyuranaho no guhindura imirongo.",
      fr: "Une ligne continue interdit tout franchissement ou dépassement avant le carrefour.",
    },
  },
  {
    id: "rota-int-amber-light",
    category: "intersections",
    difficulty: "easy",
    svgSignId: "traffic_lights",
    correctAnswer: "A",
    prompt: {
      en: "The traffic signal turns steady amber while you still have plenty of distance to stop safely. What do you do?",
      rw: "Itara rihindutse umuhondo ugifite intera ihagije yo guhagarara neza. Ukora iki?",
      fr: "Le feu passe à l'orange fixe alors que vous avez la distance pour vous arrêter. Que faites-vous ?",
    },
    options: {
      en: [
        "Brake smoothly and stop before the stop line",
        "Accelerate hard to beat the red light",
        "Reverse behind the crosswalk",
        "Close both eyes and proceed",
      ],
      rw: [
        "Funga feri buhoro uhagarare mbere y'umurongo",
        "Ongeramo umuvuduko ngo utagera ku itara ritukura",
        "Subira inyuma y'umwanya w'abanyamaguru",
        "Komeza udafunze feri",
      ],
      fr: [
        "Freiner progressivement et s'arrêter avant la ligne",
        "Accélérer pour passer avant le rouge",
        "Faire marche arrière",
        "Continuer sans ralentir",
      ],
    },
    explanation: {
      en: "Steady amber warns that red is imminent; you must stop unless doing so would cause a collision.",
      rw: "Itara ry'umuhondo riburira ko ritukura rigiye kwaka; ugomba guhagarara niba bishoboka mu mutekano.",
      fr: "Le feu orange annonce le rouge et impose l'arrêt si cela peut être fait en sécurité.",
    },
  },
  {
    id: "rota-int-blocking-box",
    category: "intersections",
    difficulty: "medium",
    svgSignId: null,
    correctAnswer: "C",
    prompt: {
      en: "Traffic is backed up across the intersection even though your light is green. Should you enter?",
      rw: "Umuhanda urimo umuvundo mu isangano kandi itara ryawe ari icyatsi. Ugomba kwinjiramo?",
      fr: "La circulation bloque la sortie du carrefour malgré votre feu vert. Devez-vous vous engager ?",
    },
    options: {
      en: [
        "Yes, always enter on green",
        "Yes, stop in the middle and honk",
        "No, wait before the stop line until your exit lane is clear",
        "Drive onto the sidewalk instead",
      ],
      rw: [
        "Yego, injira buri gihe ku cyatsi",
        "Yego, hagarara hagati uvuze ihoni",
        "Oya, tegereza mbere y'umurongo kugeza aho usohokera habonetse umwanya",
        "Jya mu nzira y'abanyamaguru",
      ],
      fr: [
        "Oui, toujours entrer au vert",
        "Oui, s'arrêter au milieu en klaxonnant",
        "Non, attendre avant la ligne que la sortie soit dégagée",
        "Monter sur le trottoir",
      ],
    },
    explanation: {
      en: "Never enter an intersection unless you can clear it completely without obstructing cross traffic.",
      rw: "Ntukinjire mu isangano niba utari bubashe kurisohokamo ngo utazibira abandi.",
      fr: "Ne jamais s'engager dans un carrefour sans pouvoir en sortir complètement.",
    },
  },
  {
    id: "rota-int-roundabout-signal",
    category: "intersections",
    difficulty: "medium",
    svgSignId: "roundabout",
    correctAnswer: "B",
    prompt: {
      en: "When exiting a roundabout, which indicator signal must you use?",
      rw: "Iyo usohoka mu isangano rya rond-point, ucana irihe tara ryo gukata?",
      fr: "En sortant d'un rond-point, quel clignotant devez-vous activer ?",
    },
    options: {
      en: [
        "Left turn signal",
        "Right turn signal just before your exit",
        "Hazard warning lights",
        "No indicator is needed",
      ],
      rw: [
        "Itara ry'ibumoso",
        "Itara ry'iburyo mbere gato yo gusohoka",
        "Amatara y'ibyago",
        "Nta tara rikenewe",
      ],
      fr: [
        "Clignotant gauche",
        "Clignotant droit juste avant la sortie",
        "Feux de détresse",
        "Aucun clignotant requis",
      ],
    },
    explanation: {
      en: "Signaling right when exiting alerts waiting drivers and pedestrians to your exact departure.",
      rw: "Gucana itara ry'iburyo usohoka bibwira abategereje ko uvuye mu isangano.",
      fr: "Signaler à droite avant de sortir informe les autres usagers de votre sortie.",
    },
  },
  {
    id: "rota-int-overtake-junction",
    category: "intersections",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "D",
    prompt: {
      en: "Why is overtaking forbidden inside most unmarked intersections?",
      rw: "Kuki kunyuranaho bibujijwe mu masangano menshi atagira ibyapa?",
      fr: "Pourquoi est-il interdit de dépasser dans la plupart des carrefours non signalés ?",
    },
    options: {
      en: [
        "To preserve fuel",
        "Because asphalt is softer there",
        "To reduce horn noise",
        "Cross traffic or turning vehicles create high blind-spot collision risk",
      ],
      rw: [
        "Kugira ngo lizigame lisansi",
        "Kuko kaburimbo iba yoroshye",
        "Kugabanya urusaku rw'amahoni",
        "Ibinyabiziga bihinguka cyangwa bikata bitera ibyago byinshi byo kugongana",
      ],
      fr: [
        "Pour économiser du carburant",
        "Parce que le bitume est fragile",
        "Pour éviter le bruit",
        "Les véhicules transversaux ou tournants créent un risque élevé de collision",
      ],
    },
    explanation: {
      en: "Overtaking masks approaching vehicles on side roads and conflicts directly with turning drivers.",
      rw: "Kunyuranaho mu isangano bihisha ibindi binyabiziga bishobora guhita bikata cyangwa bigahinguka.",
      fr: "Dépasser en intersection masque les usagers latéraux et provoque des chocs violents.",
    },
  },
  {
    id: "rota-int-left-turn",
    category: "intersections",
    difficulty: "hard",
    svgSignId: null,
    correctAnswer: "A",
    prompt: {
      en: "You intend to turn left at a two-way intersection. What must you yield to before turning?",
      rw: "Ushaka gukata ibumoso mu isangano ry'imihanda y'ibice bibiri. Ni bande ubanza guha inzira?",
      fr: "Vous tournez à gauche à une intersection à double sens. À qui devez-vous céder ?",
    },
    options: {
      en: [
        "Oncoming vehicles going straight or turning right, plus crossing pedestrians",
        "Only heavy trucks",
        "Nobody once your left signal is on",
        "Vehicles waiting behind you",
      ],
      rw: [
        "Ibinyabiziga biguturutse imbere n'abanyamaguru bambuka",
        "Amakamyo manini gusa",
        "Nta n'umwe niba wacanye itara ry'ibumoso",
        "Ibinyabiziga biri inyuma yawe",
      ],
      fr: [
        "Aux véhicules venant en face (tout droit ou à droite) et aux piétons",
        "Aux poids lourds uniquement",
        "À personne une fois le clignotant activé",
        "Aux véhicules derrière vous",
      ],
    },
    explanation: {
      en: "A left turn crosses the opposing lane, so oncoming straight/right traffic and pedestrians go first.",
      rw: "Gukata ibumoso biguca mu gisate cy'abava imbere, bityo urabanza ukabaha inzira.",
      fr: "Tourner à gauche coupe la voie opposée : il faut céder au trafic venant en face et aux piétons.",
    },
  },
];

export const ROTA_GLOSSARY: RotaGlossaryTerm[] = [
  {
    id: "term-uburenganzira-gutambuka",
    category: "right_of_way",
    difficulty: "easy",
    term: {
      rw: "Uburenganzira bwo gutambuka mbere",
      en: "Right of way",
      fr: "Priorité de passage",
    },
    definition: {
      rw: "Uburenganzira ikinyabiziga cyangwa umunyamaguru afite bwo kugenda mbere y'abandi mu isangano cyangwa aho inzira zihurira.",
      en: "The legal right of a vehicle or pedestrian to proceed before other road users at a junction or crossing.",
      fr: "Le droit légal d'un véhicule ou piéton de passer avant les autres usagers à une intersection.",
    },
    trickPrompts: {
      rw: {
        direct: "Ijambo «Uburenganzira bwo gutambuka mbere» risobanura iki mu mategeko y'umuhanda?",
        scenario: "Mu isangano rya kaburimbo, umushoferi avuze ko afite uburenganzira bwo gutambuka mbere. Ni ryari bishobora kumuviramo ikosa?",
        mistake: "Ni irihe kosa abashoferi bakunda gukora bitwaje uburenganzira bwo gutambuka mbere?",
      },
      en: {
        direct: "What does 'Right of way' mean in Rwanda traffic law?",
        scenario: "Even when you have the right of way, when must you still yield to avoid a crash?",
        mistake: "What common mistake violates the true meaning of right of way?",
      },
      fr: {
        direct: "Que signifie « Priorité de passage » dans le code de la route ?",
        scenario: "Même avec la priorité de passage, dans quel cas faut-il céder pour éviter un accident ?",
        mistake: "Quelle erreur courante les conducteurs font-ils avec la priorité de passage ?",
      },
    },
  },
  {
    id: "term-isangano",
    category: "intersections",
    difficulty: "easy",
    term: {
      rw: "Isangano",
      en: "Intersection",
      fr: "Intersection",
    },
    definition: {
      rw: "Ahantu imihanda ibiri cyangwa irenga ihurira cyangwa ikambukiranyaho.",
      en: "The area where two or more roads meet or cross each other at the same level.",
      fr: "L'endroit où deux ou plusieurs routes se rejoignent ou se croisent au même niveau.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura ijambo «Isangano» mu mategeko y'umuhanda.",
        scenario: "Iyo ugiye kwinjira mu isangano ririmo umuvundo n'ubwo itara ari icyatsi, ukora iki?",
        mistake: "Ni ikihe gikorwa kibujijwe gukorera mu isangano kandi abenshi bagikora?",
      },
      en: {
        direct: "What is an 'Intersection' in driving theory?",
        scenario: "You reach an intersection with a green light, but the exit is blocked. What does the rule say?",
        mistake: "Name one risky maneuver that is prohibited inside an intersection.",
      },
      fr: {
        direct: "Que signifie le terme « Intersection » ?",
        scenario: "Le feu est vert mais l'intersection est bloquée devant vous : quelle est la règle ?",
        mistake: "Quelle manœuvre est interdite à l'intérieur d'une intersection ?",
      },
    },
  },
  {
    id: "term-umuvuduko-ntarengwa",
    category: "speed_limits",
    difficulty: "easy",
    svgSignId: "speed_50",
    term: {
      rw: "Umuvuduko ntarengwa",
      en: "Maximum speed limit",
      fr: "Vitesse maximale autorisée",
    },
    definition: {
      rw: "Umuvuduko wo hejuru cyane umushoferi atemerewe kurenza mu gice cy'umuhanda runaka.",
      en: "The highest legal speed permitted on a given stretch of road under normal, safe conditions.",
      fr: "La vitesse légale la plus élevée permise sur une route dans des conditions normales.",
    },
    trickPrompts: {
      rw: {
        direct: "Ijambo «Umuvuduko ntarengwa» risobanura iki?",
        scenario: "Ese niba icyapa kivuga 50 km/h ariko imvura igwa cyane, wemerewe kugendera kuri 50 km/h?",
        mistake: "Kuki abanyeshuri bamwe bitiranya umuvuduko ntarengwa n'umuvuduko umuntu ategetswe kugenderaho?",
      },
      en: {
        direct: "What does 'Maximum speed limit' actually mean?",
        scenario: "A sign reads 50 km/h during heavy rain. Does that mean 50 km/h is still safe and legal?",
        mistake: "Explain the mistake of treating a speed limit as a minimum required speed.",
      },
      fr: {
        direct: "Que signifie « Vitesse maximale autorisée » ?",
        scenario: "Un panneau indique 50 km/h sous forte pluie : est-ce toujours une vitesse sûre ?",
        mistake: "Quelle confusion faut-il éviter à propos de la vitesse maximale ?",
      },
    },
  },
  {
    id: "term-gutanga-inzira",
    category: "right_of_way",
    difficulty: "medium",
    svgSignId: "yield",
    term: {
      rw: "Gutanga inzira (Céder le passage)",
      en: "Give way / Yield",
      fr: "Céder le passage",
    },
    definition: {
      rw: "Kugabanya umuvuduko kandi byaba ngombwa ugahagarara kugira ngo ikinyabiziga cyangwa umunyamaguru ufite uburenganzira atambuke atabanje kwikanga.",
      en: "Slowing down and stopping if required so prioritized vehicles or pedestrians can pass safely without braking.",
      fr: "Ralentir et s'arrêter si nécessaire afin de laisser passer les usagers prioritaires sans les gêner.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura itandukaniro riri hagati yo «Gutanga inzira» no guhagarara kuri STOP.",
        scenario: "Iyo ubonye icyapa cyo gutanga inzira nta modoka iri kuza, ugenda ute?",
        mistake: "Ni ryari umushoferi avuga ko yatanze inzira kandi mu by'ukuri yishe itegeko?",
      },
      en: {
        direct: "Explain 'Give way (Yield)' and how it differs from a STOP sign.",
        scenario: "You reach a Yield sign and the main road is completely empty. Must you still stop?",
        mistake: "What action makes a driver fail a Yield maneuver during the exam?",
      },
      fr: {
        direct: "Expliquez « Céder le passage » par rapport au panneau STOP.",
        scenario: "À un céder le passage, la route est totalement libre : faut-il s'arrêter ?",
        mistake: "Quelle erreur montre qu'un conducteur n'a pas vraiment cédé le passage ?",
      },
    },
  },
  {
    id: "term-icyapa-kiburira",
    category: "road_signs",
    difficulty: "easy",
    svgSignId: "slippery",
    term: {
      rw: "Icyapa kiburira (Ibyago)",
      en: "Warning sign",
      fr: "Panneau de danger",
    },
    definition: {
      rw: "Icyapa cy'umuhondo cyangwa umweru kiri muri mpandeshatu izengurutswe n'umutuku, kibwira abashoferi ibyago biri imbere.",
      en: "A triangular sign with a red border alerting drivers in advance to a hazard ahead on the road.",
      fr: "Un panneau triangulaire bordé de rouge avertissant à l'avance d'un danger sur la chaussée.",
    },
    trickPrompts: {
      rw: {
        direct: "Icyapa kiburira kirangwa n'iyihe shusho kandi gisobanura iki?",
        scenario: "Iyo ubonye icyapa cya mpandeshatu y'umutuku, wagombye guhita ukora iki mbere y'uko ugera ku cyago?",
        mistake: "Kuki abantu bamwe bitiranya ibyapa biburira n'ibyapa bibuza?",
      },
      en: {
        direct: "How do you recognize a Warning sign and what is its purpose?",
        scenario: "You pass a triangular red-bordered sign showing a curve. Where does the hazard begin?",
        mistake: "How do warning signs differ in shape from prohibitory signs?",
      },
      fr: {
        direct: "Comment reconnaître un panneau de danger et quel est son rôle ?",
        scenario: "Vous croisez un panneau triangulaire annonçant un virage. Comment ajustez-vous votre conduite ?",
        mistake: "Quelle différence existe entre un panneau de danger et un panneau d'interdiction ?",
      },
    },
  },
  {
    id: "term-umurongo-udacikaguritse",
    category: "road_signs",
    difficulty: "medium",
    term: {
      rw: "Umurongo udacikaguritse",
      en: "Solid continuous line",
      fr: "Ligne continue",
    },
    definition: {
      rw: "Umurongo wera ucishijwe mu muhanda utavunitse, ubuza ibinyabiziga kuwurenga cyangwa kunyuranaho.",
      en: "An unbroken painted road line forbidding vehicles from crossing it to overtake or switch lanes.",
      fr: "Une ligne peinte sans interruption interdisant de la franchir pour dépasser ou changer de voie.",
    },
    trickPrompts: {
      rw: {
        direct: "«Umurongo udacikaguritse» ubujije iki ku muhanda?",
        scenario: "Niba ikinyabiziga cy'imbere kigenda gake cyane ariko hari umurongo udacikaguritse, wakirenga?",
        mistake: "Ni irihe tandukaniro riri hagati y'umurongo ucikaguritse n'udacikaguritse?",
      },
      en: {
        direct: "What does a 'Solid continuous line' mean on the roadway?",
        scenario: "A very slow tractor is ahead of you beside a solid continuous line. May you cross to overtake?",
        mistake: "When is a driver allowed to straddle a solid line?",
      },
      fr: {
        direct: "Que signifie une « Ligne continue » peinte au sol ?",
        scenario: "Un véhicule roule lentement le long d'une ligne continue : pouvez-vous le dépasser ?",
        mistake: "Quelle est la différence avec une ligne discontinue ?",
      },
    },
  },
  {
    id: "term-kunyuranaho",
    category: "intersections",
    difficulty: "medium",
    svgSignId: "no_overtaking",
    term: {
      rw: "Kunyuranaho (Kuvana inyuma ujya imbere)",
      en: "Overtaking",
      fr: "Dépassement",
    },
    definition: {
      rw: "Igikorwa cyo gusiga ikinyabiziga kigenda imbere yawe mu cyerekezo kimwe ukagaruka mu gisate cyawe.",
      en: "Passing a slower-moving vehicle traveling in the same direction and safely returning to your lane.",
      fr: "L'action de passer devant un véhicule allant dans le même sens puis de se rabattre en sécurité.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura neza ijambo «Kunyuranaho» mu mategeko y'umuhanda.",
        scenario: "Ni hehe mu muhanda kunyuranaho bibujijwe burundu n'iyo nta cyapa gihari?",
        mistake: "Kuki kunyuranaho ku muvuduko muke cyangwa ku murongo w'iburyo bishobora kuba ikosa?",
      },
      en: {
        direct: "Define 'Overtaking' in Rwanda traffic rules.",
        scenario: "Name two places where overtaking is strictly prohibited even without a sign.",
        mistake: "What key check do drivers often forget before starting to overtake?",
      },
      fr: {
        direct: "Définissez le « Dépassement » selon le code de la route.",
        scenario: "Citez deux endroits où dépasser est interdit même sans panneau.",
        mistake: "Quelle vérification essentielle est souvent oubliée avant de dépasser ?",
      },
    },
  },
  {
    id: "term-intera-yo-guhagarara",
    category: "speed_limits",
    difficulty: "hard",
    term: {
      rw: "Intera yo guhagarara",
      en: "Stopping distance",
      fr: "Distance d'arrêt",
    },
    definition: {
      rw: "Intera yose ikinyabiziga kigenda kuva umushoferi abonye icyago (igihe cyo gutekereza) kugeza gihagaze burundu (igihe cyo gufata feri).",
      en: "Total distance traveled from the moment a driver sees a hazard (reaction distance) until the vehicle fully stops (braking distance).",
      fr: "Distance totale parcourue entre la perception d'un danger (réaction) et l'arrêt complet (freinage).",
    },
    trickPrompts: {
      rw: {
        direct: "«Intera yo guhagarara» igizwe n'ibihe bice bibiri?",
        scenario: "Iyo umushoferi ananiwe cyangwa arafatwa na telefone, ni ikihe gice cy'intera yo guhagarara cyiyongera?",
        mistake: "Kuki benshi batekereza ko intera yo guhagarara ari feri gusa?",
      },
      en: {
        direct: "What two parts make up total 'Stopping distance'?",
        scenario: "If a driver is distracted by a phone, which part of stopping distance increases first?",
        mistake: "Why is stopping distance much longer than just braking distance?",
      },
      fr: {
        direct: "De quelles deux parties se compose la « Distance d'arrêt » ?",
        scenario: "Si le conducteur est fatigué, quelle partie de la distance d'arrêt augmente d'abord ?",
        mistake: "Pourquoi ne faut-il pas confondre distance de freinage et distance d'arrêt ?",
      },
    },
  },
  {
    id: "term-agace-kagendwamo",
    category: "road_signs",
    difficulty: "hard",
    term: {
      rw: "Igisate cy'umuhanda (Inzira)",
      en: "Traffic lane",
      fr: "Voie de circulation",
    },
    definition: {
      rw: "Igice cy'umuhanda giteganirijwe umurongo umwe w'ibinyabiziga, haba hari imirongo ishushanyije hasi cyangwa idahari.",
      en: "A longitudinal strip of the roadway wide enough for a single line of vehicles, marked or unmarked.",
      fr: "Une bande longitudinale de la chaussée assez large pour une file de véhicules, marquée ou non.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura icyo «Igisate cy'umuhanda» aricyo.",
        scenario: "Iyo umuhanda utashushanyijweho imirongo, umushoferi agomba kugendera mu kihe gice?",
        mistake: "Ni ryari guhindura igisate bibujijwe burundu?",
      },
      en: {
        direct: "What is a 'Traffic lane' according to road rules?",
        scenario: "On a road with no painted lane markings, where must drivers keep their vehicle?",
        mistake: "What dangerous error happens when straddling two lanes?",
      },
      fr: {
        direct: "Qu'est-ce qu'une « Voie de circulation » ?",
        scenario: "Sur une route sans marquage, où doit se placer le véhicule ?",
        mistake: "Quelle erreur fréquente commet-on en changeant de voie ?",
      },
    },
  },
  {
    id: "term-inzira-yabanyamaguru",
    category: "right_of_way",
    difficulty: "easy",
    svgSignId: "pedestrian",
    term: {
      rw: "Aho abanyamaguru bambukira",
      en: "Pedestrian crossing",
      fr: "Passage piéton",
    },
    definition: {
      rw: "Igice cy'umuhanda gishushanyijeho imirongo yera itambitse aho abanyamaguru bafite uburenganzira bwo kwambuka.",
      en: "Marked white zebra stripes across a roadway giving pedestrians legal priority to cross safely.",
      fr: "Bandes blanches peintes sur la chaussée donnant la priorité de traversée aux piétons.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura «Aho abanyamaguru bambukira» n'itegeko rihabwa abashoferi.",
        scenario: "Imbere yawe hari imodoka ihagaze kuri zebra crossing. Wemerewe kuyinyuraho?",
        mistake: "Kuki guparika hafi y'aho abanyamaguru bambukira ari bibi cyane?",
      },
      en: {
        direct: "What is a 'Pedestrian crossing' and what is the driver's duty?",
        scenario: "A car beside you stops at a pedestrian crossing. May you overtake it slowly?",
        mistake: "How close to a pedestrian crossing is parking prohibited?",
      },
      fr: {
        direct: "Que signifie un « Passage piéton » et quelle obligation impose-t-il ?",
        scenario: "Une voiture s'arrête à un passage piéton : pouvez-vous la dépasser ?",
        mistake: "Pourquoi est-il interdit de stationner juste devant un passage piéton ?",
      },
    },
  },
  {
    id: "term-guhagarara-akanya-gato",
    category: "road_signs",
    difficulty: "medium",
    term: {
      rw: "Guhagarara akanya gato (Arrêt)",
      en: "Stopping briefly vs Parking",
      fr: "Arrêt vs Stationnement",
    },
    definition: {
      rw: "Guhagarara akanya gato ni ugushyira ikinyabiziga hasi kugira ngo abantu cyangwa imizigo bijyemo cyangwa biveho; guparika ni igihe kinini utegereje.",
      en: "Stopping is briefly halting to drop off or pick up passengers/goods with the driver present; parking is leaving the vehicle stationary longer.",
      fr: "L'arrêt est bref pour embarquer ou débarquer avec conducteur présent ; le stationnement dure plus longtemps.",
    },
    trickPrompts: {
      rw: {
        direct: "Tandukanya «Guhagarara akanya gato» no «Guparika».",
        scenario: "Niba hashyizwe icyapa kibuza guparika gusa, wemerewe gukuramo umugenzi uhise ugenda?",
        mistake: "Ni ikihe cyapa kibuza byombi (guhagarara no guparika)?",
      },
      en: {
        direct: "Distinguish between 'Stopping briefly' and 'Parking'.",
        scenario: "Under a No Parking sign (single red bar), may you briefly drop off a passenger?",
        mistake: "What sign forbids both stopping AND parking?",
      },
      fr: {
        direct: "Faites la différence entre « Arrêt » et « Stationnement ».",
        scenario: "Devant un panneau stationnement interdit, peut-on déposer rapidement un passager ?",
        mistake: "Quel panneau interdit à la fois l'arrêt et le stationnement ?",
      },
    },
  },
  {
    id: "term-rond-point",
    category: "intersections",
    difficulty: "medium",
    svgSignId: "roundabout",
    term: {
      rw: "Isangano rya Rond-point",
      en: "Roundabout",
      fr: "Rond-point / Giratoire",
    },
    definition: {
      rw: "Isangano rifite ishusho y'uruziga aho ibinyabiziga bigendera mu cyerekezo kimwe bizenguruka ikirwa cyo hagati.",
      en: "A circular junction where vehicles travel one-way counter-clockwise around a central island.",
      fr: "Une intersection circulaire où les véhicules circulent dans un seul sens autour d'un îlot central.",
    },
    trickPrompts: {
      rw: {
        direct: "Sobanura imikorere ya «Rond-point» mu mategeko y'umuhanda.",
        scenario: "Ni nde ugomba gutanga inzira: uwinjira muri rond-point cyangwa uwari usanzwe uyirimo?",
        mistake: "Ni irihe kosa ry'itara ryo gukata rikorwa kenshi abantu basohoka muri rond-point?",
      },
      en: {
        direct: "Explain how a 'Roundabout' works under Rwanda road rules.",
        scenario: "Who has priority at a roundabout: entering vehicles or circulating vehicles?",
        mistake: "What signaling mistake confuses other drivers at a roundabout exit?",
      },
      fr: {
        direct: "Expliquez le fonctionnement d'un « Rond-point ».",
        scenario: "Qui a la priorité : celui qui entre ou celui qui circule déjà ?",
        mistake: "Quelle erreur de clignotant est fréquente en sortant d'un rond-point ?",
      },
    },
  },
];

export function categoryFromExamCategoryName(
  name?: string | null
): Exclude<RotaCategory, "all"> | null {
  const lower = String(name || "").trim().toLowerCase();
  if (!lower) return null;
  if (/(road\s*signs?|ibyapa|panneaux|signalisation)/.test(lower)) return "road_signs";
  if (/(right\s*of\s*way|gutambuka|priorit)/.test(lower)) return "right_of_way";
  if (/(speed\s*limits?|umuvuduko|vitesse)/.test(lower)) return "speed_limits";
  if (/(intersections?|amasangano|carrefour|rond)/.test(lower)) return "intersections";
  return lower.replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || null;
}

export function classifyQuestionCategory(
  text: string,
  hasImage: boolean
): Exclude<RotaCategory, "all"> {
  const lower = text.toLowerCase();
  if (
    hasImage ||
    /\b(sign|icyapa|ibyapa|panneau|panel|triangle|octagon|mpandeshatu|symbol)\b/.test(lower)
  ) {
    return "road_signs";
  }
  if (/\b(speed|km\/h|umuvuduko|vitesse|brake|braking|feri|limit)\b/.test(lower)) {
    return "speed_limits";
  }
  if (
    /\b(roundabout|intersection|isangano|carrefour|giratoire|light|itara|feu|amber|umuhondo|overtak|kunyuranaho|dépasse)\b/.test(
      lower
    )
  ) {
    return "intersections";
  }
  if (
    /\b(priority|yield|right of way|gutambuka|uburenganzira|pedestrian|umunyamaguru|piéton|ambulance|police|priorité)\b/.test(
      lower
    )
  ) {
    return "right_of_way";
  }
  return "right_of_way";
}

export function getRotaFallbackQuestions(
  language: RotaLanguage,
  category: RotaCategory = "all",
  difficulty: RotaDifficulty = "all",
  search = ""
): RotaQuestionSearchItem[] {
  const q = search.trim().toLowerCase();
  const letters: RotaOptionLetter[] = ["A", "B", "C", "D"];

  return FALLBACK_BANK.filter((item) => {
    if (category !== "all" && item.category !== category) return false;
    if (difficulty !== "all" && item.difficulty !== difficulty) return false;
    if (q) {
      const hay = `${item.prompt[language]} ${item.prompt.en} ${item.prompt.rw} ${item.explanation[language]}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).map((item) => ({
    id: item.id,
    prompt: item.prompt[language],
    category: item.category,
    difficulty: item.difficulty,
    options: letters.map((letter, idx) => ({
      letter,
      text: item.options[language][idx],
    })),
    correctAnswer: item.correctAnswer,
    explanation: item.explanation[language],
    svgSignId: item.svgSignId || null,
    imageUrl: null,
    source: "rota",
  }));
}

export function searchRotaGlossary(
  language: RotaLanguage,
  category: RotaCategory = "all",
  search = ""
): RotaGlossaryTerm[] {
  const q = search.trim().toLowerCase();
  return ROTA_GLOSSARY.filter((entry) => {
    if (category !== "all" && entry.category !== category) return false;
    if (q) {
      const hay = `${entry.term.rw} ${entry.term.en} ${entry.term.fr} ${entry.definition[language]}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function buildGlossaryMcqDistractors(
  termId: string,
  language: RotaLanguage
): string[] {
  const others = ROTA_GLOSSARY.filter((g) => g.id !== termId);
  const shuffled = [...others].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 3).map((g) => g.definition[language]);
}
