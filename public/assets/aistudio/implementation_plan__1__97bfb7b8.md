# Scenario Practice: Rwandan Official Gazette Road-Rules Puzzle Game

An interactive 2D driving-rules puzzle game embedded directly inside the Exam Center (`Scenario Practice`), where learners tap vehicles and pedestrians in exact go-first order across animated intersections and crosswalks to earn arcade level mastery backed by Rwandan Official Gazette legal citations.

---

## User Review & Critical Decisions

> [!IMPORTANT]
> All four core product choices below were confirmed during clarification and govern the architecture and design of Scenario Practice.

- **Confirmed Decision 1 — Launch Location**: Accessible **inside Exam Center as Scenario Practice**, appearing alongside Individual Exam and Group Exam once the learner chooses an exam language (`Kinyarwanda`, `English`, or `French`), plus a deep-link parameter (`mode=scenario`) for instant entry.
- **Confirmed Decision 2 — Core Puzzle Mechanic**: Learners solve each traffic scenario by **tapping vehicles and pedestrians directly on the road canvas in exact go-first order** (`1st`, `2nd`, `3rd`, …), with undo/reset controls and animated traffic playback showing how the intersection clears.
- **Confirmed Decision 3 — Legal Scenario Coverage**: Three progressive Rwandan Official Gazette chapters covering **Intersections & Right-of-Way Priority**, **Driver vs. Pedestrian & Zebra Crossings**, and **Traffic Police, Traffic Lights & Emergency Vehicles**.
- **Confirmed Decision 4 — Progression & Legal Feedback**: **Arcade level progression** with star ratings per puzzle and structured **Rwandan Official Gazette article citations** (`Presidential Decree N° 85/01 of 02/09/2002` and its amendments) revealed right after each attempt.

---

## 1. Overview & Core Concept

- **What It Does**: Transforms Rwanda provisional driving-license rules from passive multiple-choice memorization into an interactive 2D spatial puzzle arena. Each level renders a top-down road scene—complete with lane markings, legal Rwandan road signs, traffic lights, a gesturing traffic police officer where applicable, directional turn indicators on cars, and pedestrians at zebra crossings. Players determine who moves first by tapping road users in sequence, submit their order, and watch the animated traffic flow resolve alongside the governing Official Gazette legal reasoning.
- **Target Audience**: Student drivers preparing for the Rwanda National Police provisional driving exam (in Kinyarwanda, English, or French) who struggle with multi-car intersection priority, pedestrian right-of-way while turning, and the legal signal hierarchy.
- **Key Value**: Bridges legal rules (`Itegeko / Gazeti ya Leta`) directly to visual spatial judgment so learners understand *why* a vehicle or pedestrian yields rather than guessing text options blindly.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Entry & Language Alignment (Zero-State -> Chapter Hub)**
   - In Exam Center, after choosing `Kinyarwanda`, `English`, or `French`, the mode selection grid presents a third primary card: **Scenario Practice** (alongside Individual Exam and Group Exam).
   - Entering Scenario Practice opens the **Arcade Chapter & Level Map**, displaying 3 Rwandan Gazette chapters (15 progressive puzzle levels total, 5 per chapter), total stars earned, mastery accuracy, and immediate resume into the next unsolved level.
   - Level 1 of each chapter starts unlocked so learners can jump directly into Intersections, Pedestrian Crossings, or Police/Emergency priority; completing a level unlocks the next level in that chapter.

2. **Active Puzzle Gameplay (Tap-to-Order Stage)**
   - The screen uses a balanced two-zone layout: a dominant **Interactive Road Canvas** (`60%–70%` width on desktop, top visual stage on mobile) paired with a compact **Control & Sequence Deck** on the right/bottom.
   - Each clickable road user (car with blinking turn indicator, ambulance/emergency vehicle, pedestrian at a crosswalk) has an unmistakable high-contrast bounding target ($\ge 48\text{px}$), directional heading arrow, and clear identifier badge (`A`, `B`, `C`, `Pedestrian`).
   - **Tap-to-Order Interaction**:
     - Tapping an unassigned actor assigns the next step (`1st`, `2nd`, `3rd`) directly onto its badge and adds it to the ordered queue strip.
     - Tapping an already-ordered actor removes it (and cleanly re-numbers any subsequent selections), alongside dedicated `Undo`, `Clear Order`, and `Check Priority Order` buttons.
     - Keyboard accessibility supports `1–4` / `Tab` selection and `Enter` to submit.

3. **Animated Resolution & Rwandan Gazette Citation Reveal**
   - Upon submission, the canvas switches smoothly to **Playback Mode**:
     - Gentle synthesized Web Audio API chimes signal correct vs. incorrect sequences (with a mute toggle in the HUD).
     - Each vehicle or pedestrian animates cleanly through the intersection along its intended path (yielders wait while priority holders clear first) using compositor-only transforms (`transform`, `opacity`).
     - If incorrect, both **Your Order** and the **Legal Order** are highlighted side-by-side with explicit status text and icons (`Passed` / `Yield Error`).
   - **Legal Citation Card**: Displays a concise, localized breakdown in the active language (`rw`, `en`, `fr`), citing the exact Rwandan Gazette legal basis (e.g., *Presidential Decree N° 85/01 of 02/09/2002* — hierarchy: Traffic Police > Traffic Lights > Road Signs > Markings; right-hand rule at uncontrolled junctions; mandatory pedestrian yield at zebra crossings and while turning; emergency vehicle priority with active siren/blue light), followed by `Replay Animation`, `Retry Level`, or `Next Level`.

4. **Chapter Completion Summary**
   - Finishing a 5-level chapter reveals a score breakdown (`3 stars` on first-try accuracy, `2 stars` within 2 tries, `1 star` on completion), a summary of Gazette principles mastered, and one-click progression to the next chapter or return to Exam Center.

### Visual Identity & Theme

- **Aesthetic Direction**: Clean, crisp **tactical driving-instruction simulator** modeled after official Rwandan road markings and European/Rwandan enamel signage—structured, legible, and calm rather than noisy arcade neon.
- **60-30-10 Color Palette & Theme Tokens**:
  - **60% Primary Stage & Canvas**: Clean neutral outer workspace (`hsl(var(--background))` / `hsl(var(--card))`) framing a deep matte asphalt intersection canvas (`#1E293B` roadbed with subtle curb shoulders `#334155` and crisp `#F8FAFC` road markings & zebra stripes).
  - **30% Structural UI Panels & Signs**: Subtle hairline borders (`hsl(var(--border))`), high-contrast off-white enamel road sign faces (`#FFFFFF` with regulatory `#DC2626` red or `#2563EB` mandatory blue), and clean control deck surfaces (`hsl(var(--secondary))`).
  - **10% Focal Semantic Accents**: Primary emerald (`hsl(var(--primary))` / `#10B981`) for active sequence confirmation and pass states; warning amber (`hsl(var(--warning))` / `#F59E0B`) for turn indicators and yield cues; signal red (`hsl(var(--destructive))` / `#DC2626`) strictly paired with text/icons for stop violations and emergency beacons.
- **Typography & Tabular Discipline**:
  - Uses clean geometric sans display (`Plus Jakarta Sans`) and body (`DM Sans`) styling where distinct from app defaults, while preserving existing Navo theme CSS variables (`--background`, `--card`, `--primary`, `--border`) for full Light/Dark mode compatibility.
  - All level numbers, step badges (`1`, `2`, `3`), star counts, and accuracy metrics enforce `tabular-nums` (`font-variant-numeric: tabular-nums`) and single-line `whitespace-nowrap` controls.
- **Zero-Pill & Anti-Slop Discipline**:
  - Level counts, chapter indices, and Gazette references render as clean inline typographic metadata separated by `·` rather than decorative pill capsules.
  - No pulsing dots, no fake status tickers, and no hue-only state indicators—every yield, stop, or priority outcome pairs color with an icon and explicit label.

### Interactive Feedback & Motion

- Actor taps settle in $\le 180\text{ms}$ using `cubic-bezier(0.16, 1, 0.3, 1)` scale/ring feedback and respect `prefers-reduced-motion`.
- Animated car and pedestrian trajectories replay step-by-step across the intersection (~600ms per priority wave) with an explicit `Replay` button so learners can inspect why one vehicle had to hold before entering.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Curated Legal Scenario Engine vs. Live AI-Generated Puzzles**
  - *Chosen Approach*: Author a deterministic, structured catalog of 15 verified Rwandan Gazette scenarios (with full `rw`, `en`, and `fr` copy, SVG geometry coordinates, legal sign assignments, and Gazette legal citations) driven by a reusable interactive stage renderer.
  - *Why*: Legal driving rules allow zero ambiguity—wrong right-of-way answers would mislead students preparing for police exams. Curated spatial coordinates guarantee crisp geometry, zero overlapping cars, instant offline availability, and exact legal accuracy.
  - *Alternatives Considered*: Dynamically generating intersections with an LLM at runtime; passed over due to spatial coordinate drift and risk of legally inaccurate traffic citations.

- **Decision 2 — Integrated Exam Center Mode vs. Separate Standalone App**
  - *Chosen Approach*: Mount Scenario Practice inside the existing Exam Center launcher and workspace flow (with optional `mode=scenario` deep link).
  - *Why*: Matches the confirmed user flow, inherits the learner's chosen exam language immediately, and fits naturally alongside Individual Exam and Group Exam without cluttering the OS Desktop.
  - *Alternatives Considered*: Creating a separate OS desktop icon or embedding inside Rota multiplayer rooms; passed over per user clarification.

- **Decision 3 — Client-First Progress Persistence with Existing Cache Layer**
  - *Chosen Approach*: Persist chapter unlocks, per-level best star ratings, first-try accuracy, and attempts per user in `studentCache` / `localStorage` (keyed by authenticated user ID), making progress instantaneous both online and offline.
  - *Why*: Zero database schema migration risk, sub-millisecond reads on launch, and seamless offline study compatibility alongside existing offline exam rules.
  - *Alternatives Considered*: Adding new Supabase migration tables immediately; deferred as a future enhancement if cross-device leaderboard sync is later requested.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Hierarchy

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                          Exam Center Workspace                            │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │  Launcher Stage (Language Selection -> Mode Cards)                  │  │
│  │  [ Individual Exam ]   [ Group Exam ]   [ Scenario Practice (NEW) ] │  │
│  └──────────────────────────────────┬──────────────────────────────────┘  │
│                                     ▼                                     │
│  ┌─────────────────────────────────────────────────────────────────────┐  │
│  │  Scenario Practice Shell (State Machine & Progression Store)        │  │
│  │  State: CHAPTER_MAP -> PLAYING -> PLAYBACK_REVIEW -> CHAPTER_CLEAR  │  │
│  │                                                                     │  │
│  │  ┌───────────────────────────────┐  ┌────────────────────────────┐  │  │
│  │  │  2D Road Canvas Stage         │  │  Sequence & Gazette Deck   │  │  │
│  │  │  • Top-down intersection SVG  │  │  • Selected order queue    │  │  │
│  │  │  • Legal Rwandan road signs   │  │  • Undo / Reset / Submit   │  │  │
│  │  │  • Traffic lights & Police    │  │  • Localized Gazette rule  │  │  │
│  │  │  • Tappable cars & pedestrians│  │    & article explanation   │  │  │
│  │  │  • Animated path playback     │  │  • Replay & Next Level CTA │  │  │
│  │  └───────────────┬───────────────┘  └──────────────┬─────────────┘  │  │
│  └──────────────────┼─────────────────────────────────┼────────────────┘  │
└─────────────────────┼─────────────────────────────────┼───────────────────┘
                      ▼                                 ▼
┌────────────────────────────────────────┐ ┌────────────────────────────────┐
│  Verified Rwandan Gazette Scenario     │ │  Per-User Arcade Progress      │
│  Catalog (15 Scenarios x 3 Chapters)   │ │  Cache + Synthesized Audio FX  │
│  • Intersections & Right of Way        │ │  • Stars, attempts, unlocks    │
│  • Driver vs. Pedestrian & Crosswalks  │ │  • Offline-safe persistence     │
│  • Police, Lights & Emergency Vehicles │ │  • Web Audio move/win chimes   │
└────────────────────────────────────────┘ └────────────────────────────────┘
```

### Data Model & State

- **Scenario Definition**:
  - Metadata: unique ID, chapter (`intersections` | `pedestrians` | `controls_emergency`), difficulty tier (`1–5`), localized titles/prompts (`rw`, `en`, `fr`).
  - Road Layout Spec: geometry type (`four_way`, `t_junction`, `roundabout`, `crosswalk_straight`, `police_junction`), traffic control fixtures (traffic lights with live color state, traffic police orientation/hand signal, legal road sign placements).
  - Interactive Actors: array of clickable vehicles/pedestrians (`id`, `kind`: sedan / truck / bus / moto / ambulance / pedestrian, `badge`: `A`/`B`/`C`/`P`, initial lane position & rotation, turn indicator `left`/`right`/`straight`, exit animation path vector, priority rank).
  - Legal Answer & Citation: exact valid go-first actor ID order (supporting equivalent simultaneous non-conflicting clears where legally applicable), plus structured Gazette citation (`Presidential Decree N° 85/01 of 02/09/2002` + Official Gazette rule summary & concise bullet steps in `rw`, `en`, `fr`).
- **Player Session & Arcade Store**:
  - Per-level record: `stars` (`0–3`), `attempts`, `bestSolvedAt`, `lastOrder`.
  - Ephemeral play state: `phase` (`CHAPTER_MAP` | `PLAYING` | `PLAYBACK_REVIEW` | `CHAPTER_CLEAR`), `selectedOrder: string[]`, `playbackWave: number`, `muted: boolean`.

### Interactive Component & State Mapping

- **Exam Center Mode Card -> Scenario Hub**: Clicking **Scenario Practice** switches `ExamView` into the Scenario Practice shell using the selected exam language (`Kinyarwanda`, `English`, or `French`) with a clean `Back to Exam Center` action in the top bar.
- **Chapter & Level Selection -> Active Puzzle**: Selecting any unlocked level resets `selectedOrder = []`, sets `phase = 'PLAYING'`, and mounts the scenario geometry and actors cleanly.
- **Actor Tap (`onToggleActor(actorId)`)**:
  - If `actorId` is not in `selectedOrder`, appends it and plays a subtle tap tick sound.
  - If `actorId` is already selected, removes it cleanly so all remaining step badges re-number contiguously.
- **Sequence Controls (`Undo`, `Clear Order`, `Check Priority Order`)**:
  - Disabled until at least one actor is tapped; `Check Priority Order` locks input once all actors in the scenario are ranked, evaluates correctness against valid legal sequences, awards stars (`3★` on 1st attempt, `2★` on 2nd, `1★` thereafter), persists progress, switches to `PLAYBACK_REVIEW`, and triggers sequential wave animation across the road canvas.
- **Playback Replay & Navigation**:
  - `Replay` resets `playbackWave` and re-runs the animated vehicle/pedestrian clearance without altering stars; `Retry Level` clears `selectedOrder` back into `PLAYING`; `Next Level` advances directly to the next puzzle or `CHAPTER_CLEAR`.

### Verification Plan

- Confirm zero TypeScript compilation errors and zero ESLint errors across all modified and newly created modules.
- Verify in the live dev server that opening **Exam Center**, choosing each language (`Kinyarwanda`, `English`, `French`), launching **Scenario Practice**, solving intersection and pedestrian puzzles via actor tapping, replaying animations, inspecting Gazette citations, and switching back to **Individual / Group Exam** work smoothly across desktop and mobile viewports in both Light and Dark themes.
