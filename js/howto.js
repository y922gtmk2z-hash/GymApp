// How to do every built-in exercise: start and finish poses for figure.js, and short written steps. Pure data.
// Poses are in figure.js units: floor at y 90, a standing hip at y 52, t = forward lean of the trunk in degrees.
// `palm`: which way a hand bends at the wrist. `bell`: how far a kettlebell is turned in the hand. On a first pose, `sweep` is arms that come towards you, and `clear` a bar that goes up past the face.

// ---------- Shared positions ----------
const stand = { hip: [56, 52.3], t: 0, foot: [55, 87] };
const flat = { hip: [62, 60], t: -90, foot: [76, 87] }; // lying on a bench
const incline = { hip: [60, 66], t: -55, foot: [78, 87] };
const seated = { hip: [50, 66], t: -5, foot: [66, 87] };
const plankTop = { hip: [50.6, 71.2], t: 68.6, foot: [18, 84], toe: 15, hand: [75, 87] };
const plankLow = { hip: [52.9, 81], t: 85, foot: [18, 84], toe: 15, hand: [75, 87] };
const hinge = { hip: [44, 55], t: 72, foot: [56, 87] };
const F = { front: true, hip: [60, 52.3] }; // facing you
const B = { ...F, back: true }; // seen from behind
const FS = { front: true, hip: [60, 65], knee: [66.5, 70], foot: [67, 87] }; // sitting, facing you
const lie = { hip: [54, 83], t: -90, foot: [76, 87], hand: [48, 87] }; // on the floor, face up
const FLOOR = ['floor'];
const BENCH = ['back', -5, 41];
const RAISED = ['back', -2, 42];
const DB2 = (ang = 0) => ['db', 'hand', ang];

const G = {};
const add = (id, labels, poses, gear, steps, avoid, note) => { G[id] = { frames: poses.map((pose, i) => [labels[i], pose]), gear: [FLOOR, ...gear], steps, avoid, ...(note ? { note } : {}) }; };

// ---------- Chest ----------
add('bench_bb', ['Start', 'Lower'], [{ ...flat, hand: [38, 35.3] }, { ...flat, hand: [44, 51] }], [BENCH, ['plate', 'hand']], [
  'Lie with your eyes under the bar, feet flat, shoulder blades squeezed together.',
  'Grip a little wider than your shoulders. Lift the bar off and hold it above your shoulders.',
  'Lower it under control to the middle of your chest, elbows about 45° from your sides.',
  'Press back up until your arms are straight.'], 'Bouncing the bar off your chest, or lifting your hips. Use the safety bars or a spotter when it gets heavy.');
add('incline_bb', ['Start', 'Lower'], [{ ...incline, hand: [43.1, 27.4] }, { ...incline, hand: [50, 43] }], [RAISED, ['plate', 'hand']], [
  'Set the bench to about 30°. Sit back with your feet flat and shoulder blades squeezed together.',
  'Hold the bar above your upper chest with straight arms.',
  'Lower it to just below your collarbones.',
  'Press up until your arms are straight.'], 'Setting the bench too steep, which turns it into a shoulder press.');
add('bench_db', ['Start', 'Lower'], [{ ...flat, hand: [38, 35.3] }, { ...flat, hand: [42, 52] }], [BENCH, ['dbe', 'hand']], [
  'Sit with the dumbbells on your thighs, then lie back and bring them to your shoulders.',
  'Press them up above your chest, palms facing your feet.',
  'Lower until the dumbbells are level with your chest.',
  'Press up and slightly together.'], 'Letting your elbows flare straight out to the sides.');
add('incline_db', ['Start', 'Lower'], [{ ...incline, hand: [43.1, 27.4] }, { ...incline, hand: [47, 45] }], [RAISED, ['dbe', 'hand']], [
  'Set the bench to about 30°. Bring the dumbbells to your shoulders as you sit back.',
  'Press them up above your upper chest.',
  'Lower until you feel a stretch across your chest.',
  'Press back up without knocking them together.'], 'Arching your lower back off the bench.');
add('chest_press_m', ['Start', 'Press'], [{ ...seated, hand: [58, 46] }, { ...seated, hand: [72.5, 44.1] }], [['seat'], ['back', 4, 34, 1], ['over', 'hand', [72, 16]], ['bar', [72, 16]]], [
  'Set the seat so the handles line up with the middle of your chest.',
  'Sit with your back and head against the pad.',
  'Press forward until your arms are almost straight.',
  'Return slowly, stopping just before the weights touch.'], 'Letting your shoulders roll forward at the end.');
add('pushup', ['Start', 'Lower'], [plankTop, plankLow], [], [
  'Hands a little wider than your shoulders, body in a straight line from head to heels.',
  'Tighten your stomach and glutes.',
  'Lower until your chest is just above the floor, elbows about 45° from your sides.',
  'Push the floor away until your arms are straight.'], 'Sagging hips. If you can\'t keep a straight line, put your hands on a bench or drop to your knees.');
add('deficit_pushup', ['Start', 'Lower'], [{ hip: [49.1, 67.9], t: 62.6, foot: [18, 84], toe: 15, hand: [75, 81] }, { hip: [52.8, 79.5], t: 84, foot: [18, 84], toe: 15, hand: [75, 81] }], [['box', 68, 83.5, 14, 7]], [
  'Put your hands on two sturdy blocks or handles, a little wider than your shoulders.',
  'Hold a straight line from head to heels.',
  'Lower until your chest drops just below your hands.',
  'Push back up until your arms are straight.'], 'Going deeper than your shoulders are comfortable with.');
add('cable_fly', ['Start', 'Bring together'], [{ ...F, sweep: true, elbow: [82, 31], hand: [92, 26] }, { ...F, elbow: [76.5, 38], hand: [64, 41] }], [['cable', [114, 6], 'hand']], [
  'Set both pulleys at about shoulder height. Step forward with one foot in front.',
  'Start with your arms open and a slight bend in your elbows.',
  'Bring your hands together in front of your chest, as if hugging a tree.',
  'Open slowly until you feel a stretch.'], 'Bending and straightening your elbows. The movement comes from the shoulders.');
add('db_fly', ['Start', 'Open'], [{ ...F, sweep: true, hip: [60, 60], elbow: [74.5, 38.5], hand: [67, 37] }, { ...F, hip: [60, 60], elbow: [82.5, 38], hand: [93, 36] }], [['box', 51, 14, 18, 52], ['db', 'hand', 90]], [
  'Lie on a flat bench with the dumbbells above your chest, palms facing each other.',
  'Keep a slight bend in your elbows.',
  'Open your arms wide until you feel a stretch across your chest.',
  'Bring them back together along the same arc.'], 'Going too heavy or too deep. This one is about the stretch, not the weight.', 'Seen from above, lying on a bench.');
G.db_fly.gear.shift();
add('pec_deck', ['Start', 'Bring together'], [{ ...FS, sweep: true, elbow: [82, 42], hand: [92, 37] }, { ...FS, elbow: [75.5, 48], hand: [63.5, 46] }], [['box', 50, 22, 20, 50], ['over', ['hand', 0, -9], ['hand', 0, 7]]], [
  'Set the seat so the handles are at chest height.',
  'Sit with your back flat against the pad and a slight bend in your elbows.',
  'Bring the handles together in front of your chest and pause.',
  'Open slowly until you feel a stretch.'], 'Letting the weight pull your shoulders back at the end.');

add('smith_bench', ['Start', 'Lower'], [{ ...flat, hand: [42, 35.6] }, { ...flat, hand: [42, 51] }], [BENCH, ['line', [42, 0], [42, 90]], ['plate', 'hand']], [
  'Set the bench so the bar comes down to the middle of your chest. Set the safety stops just below that.',
  'Grip a little wider than your shoulders and turn the bar to unhook it.',
  'Lower it under control to your chest.',
  'Press up until your arms are straight. Turn the bar to hook it back.'], 'Lying too far up or down the bench. The bar only moves straight up and down.');
add('incline_pushup', ['Start', 'Lower'], [{ hip: [48.7, 61.6], t: 50, foot: [22, 84], toe: 15, hand: [79, 68.5] }, { hip: [53.1, 68.2], t: 63, foot: [22, 84], toe: 15, hand: [79, 68.5] }], [['box', 71, 71, 30, 19.5]], [
  'Put your hands on something sturdy, such as a kitchen counter, a sofa or a stair.',
  'Walk your feet back until your body is straight from head to heels.',
  'Lower your chest to the edge, elbows about 45° from your sides.',
  'Push back up until your arms are straight.'], 'Letting your hips sag. The lower your hands, the harder it gets.');
add('decline_pushup', ['Start', 'Lower'], [{ hip: [52.9, 62.8], t: 88.6, foot: [18, 63.5], toe: 15, hand: [78, 87] }, { hip: [51.9, 71.8], t: 104, foot: [18, 63.5], toe: 15, hand: [78, 87] }], [['box', 5, 70, 24, 20.5]], [
  'Put your feet on a sturdy chair or step and your hands on the floor.',
  'Hold a straight line from head to heels.',
  'Lower until your chest is just above the floor.',
  'Push the floor away until your arms are straight.'], 'Letting your lower back sag. Use a lower step if it does.');

// ---------- Back ----------
const hung = (y) => ({ ...B, hip: [60, y], knee: [64.5, y + 18], foot: [63.5, y + 34] });
add('pullup', ['Hang', 'Pull'], [{ ...hung(45.5), elbow: [75, 9.5], hand: [77, -2] }, { ...hung(31), elbow: [81, 10], hand: [77, -2] }], [['line', [26, -2], [94, -2], 'eq-bar', 'one']], [
  'Hang from the bar with palms facing away, hands wider than your shoulders.',
  'Pull your shoulders down, then drive your elbows towards your ribs.',
  'Keep going until your chin is over the bar.',
  'Lower all the way until your arms are straight.'], 'Swinging or kicking. Use a band or a box for help if you need it.', 'Seen from behind.');
add('row_bb', ['Start', 'Pull'], [{ hip: [47, 54], t: 58, foot: [54, 87], hand: [68, 65.8] }, { hip: [47, 54], t: 58, foot: [54, 87], hand: [59, 52.5] }], [['plate', 'hand']], [
  'Stand with feet hip width. Push your hips back until your chest faces the floor at about 45°.',
  'Let the bar hang from straight arms, back flat.',
  'Pull the bar to your lower ribs, leading with your elbows.',
  'Lower it under control.'], 'Rounding your back, or standing up to heave the weight.');
add('chinup', ['Hang', 'Pull'], [{ hip: [62, 47], t: 0, foot: [55, 80], toe: 30, hand: [64, -2] }, { hip: [58, 33], t: -8, foot: [50, 65], toe: 30, hand: [64, -2] }], [['bar', [64, -2]]], [
  'Hang from the bar with palms facing you, hands shoulder width.',
  'Pull your shoulders down, then bend your elbows to pull up.',
  'Keep going until your chin is over the bar.',
  'Lower slowly until your arms are straight.'], 'Stopping halfway down. Full range builds more strength.');
add('lat_pulldown', ['Start', 'Pull'], [{ ...FS, back: true, elbow: [77, 27.5], hand: [80, 15] }, { ...FS, back: true, elbow: [81, 48], hand: [80, 35] }], [['seat', 'one'], ['cable', [60, -10], 'grip', 'one'], ['line', 'hand', 'handL', 'eq-bar', 'one']], [
  'Set the thigh pad so it holds you down. Grip the bar wider than your shoulders.',
  'Sit tall with a slight lean back.',
  'Pull the bar to the top of your chest, driving your elbows down.',
  'Let it rise slowly until your arms are straight.'], 'Pulling the bar behind your neck, or leaning far back to use your weight.', 'Seen from behind.');
add('cs_row_db', ['Start', 'Pull'], [{ hip: [44, 62], t: 52, foot: [34, 86], toe: 60, hand: [64, 71.7] }, { hip: [44, 62], t: 52, foot: [34, 86], toe: 60, hand: [55, 57] }], [['chest', -3, 27], DB2()], [
  'Set a bench to about 45° and lie face down with your chest on it.',
  'Let the dumbbells hang from straight arms.',
  'Pull them to the sides of your ribs and squeeze your shoulder blades.',
  'Lower until your arms are straight.'], 'Lifting your chest off the bench to finish the rep.');
add('row_ub', ['Start', 'Pull'], [{ hip: [47, 54], t: 48, foot: [54, 87], hand: [65.2, 62.2] }, { hip: [47, 54], t: 48, foot: [54, 87], hand: [56, 53.5] }], [['plate', 'hand']], [
  'Hold the bar with palms facing forward, hands shoulder width.',
  'Push your hips back and lean forward, back flat, arms straight.',
  'Pull the bar to your stomach, keeping your elbows close.',
  'Lower until your arms are straight.'], 'Standing up as you pull. If your back moves, use less weight.');
const shrugging = (up) => ({ ...B, long: 24.5 + up, head: [60, 16.3], elbow: [72.4, 40.8 - up], hand: [73.5, 52.3 - up] });
add('shrug_bb', ['Start', 'Shrug'], [shrugging(0), shrugging(3.6)], [['line', 'hand', 'handL', 'eq-bar', 'one'], ['line', 'hand', ['hand', 19, 0], 'eq-bar'], ['over', ['hand', 14, -7], ['hand', 14, 7], 'eq-pad']], [
  'Stand tall with the bar at your thighs, hands just outside your legs.',
  'Keep your arms straight.',
  'Lift your shoulders straight up towards your ears and pause.',
  'Lower slowly.'], 'Rolling your shoulders, or bending your arms to help.', 'Seen from behind.');
add('row_db', ['Start', 'Pull'], [{ hip: [44, 55], t: 66, foot: [36, 86], foot2: [60, 86], hand2: [62, 67], hand: [68, 69.7] }, { hip: [44, 55], t: 66, foot: [36, 86], foot2: [60, 86], hand2: [62, 67], hand: [56, 55] }], [DB2()], [
  'Step one foot forward and lean over, with your free hand on your thigh or a bench.',
  'Let the weight hang straight down, back flat.',
  'Pull it towards your hip, keeping your elbow close.',
  'Lower until your arm is straight. Finish one side, then switch.'], 'Twisting your body to lift the weight.');
add('cable_row', ['Start', 'Pull'], [{ hip: [38, 68], t: 14, foot: [70, 74], toe: 165, hand: [67.3, 52.4] }, { hip: [38, 68], t: -3, foot: [70, 74], toe: 165, hand: [49, 56] }], [['seat'], ['line', [73, 62], [73, 82]], ['cable', [108, 58], 'hand']], [
  'Sit with your feet on the plate and knees slightly bent.',
  'Hold the handle with straight arms and sit tall.',
  'Pull it to your stomach and squeeze your shoulder blades together.',
  'Let your arms straighten slowly.'], 'Rocking back and forth to move the weight.');
add('machine_row', ['Start', 'Pull'], [{ ...seated, t: 4, hand: [75.8, 47.2] }, { ...seated, t: 4, hand: [62.5, 51] }], [['seat'], ['line', [60, 66], [60, 80]], ['pad', [59.5, 44], [59, 62]], ['over', 'hand', [82, 18]], ['bar', [82, 18]]], [
  'Set the chest pad so you can just reach the handles with straight arms.',
  'Sit tall with your chest on the pad.',
  'Pull back, driving your elbows behind you.',
  'Return slowly until your arms are straight.'], 'Letting your chest come off the pad.');
add('inverted_row', ['Start', 'Pull'], [{ hip: [63.7, 78.6], t: -79.2, foot: [98, 85], toe: 150, hand: [43, 49.5] }, { hip: [66.5, 70.7], t: -64.1, foot: [98, 85], toe: 150, hand: [43, 49.5] }], [['line', [43, 49], [43, 90]], ['plate', [43, 49.5], 4.5]], [
  'Set a bar at about hip height and lie underneath it.',
  'Hold it a little wider than your shoulders, body straight, heels on the floor.',
  'Pull your chest up to the bar.',
  'Lower until your arms are straight.'], 'Letting your hips sag. Bend your knees to make it easier.');
add('straight_arm_pd', ['Start', 'Pull down'], [{ hip: [48, 53], t: 20, foot: [52, 87], arm: [122, 122] }, { hip: [48, 53], t: 20, foot: [52, 87], arm: [12, 14] }], [['cable', [112, -6], 'hand'], ['bar', 'hand']], [
  'Set the pulley high. Hold the bar with straight arms and step back.',
  'Lean forward slightly from the hips.',
  'Sweep the bar down to your thighs, keeping your arms straight.',
  'Let it rise slowly to shoulder height.'], 'Bending your elbows, which turns it into a pushdown.');
add('band_row', ['Start', 'Pull'], [{ hip: [40, 83], t: 6, foot: [73, 86], toe: 175, hand: [64.4, 70.2] }, { hip: [40, 83], t: -2, foot: [73, 86], toe: 175, hand: [50, 70] }], [['band', ['foot', 3, -3], 'hand']], [
  'Sit on the floor with your legs out and loop the band around your feet.',
  'Hold the ends with straight arms and sit tall.',
  'Pull your hands to your ribs and squeeze your shoulder blades.',
  'Straighten your arms slowly.'], 'Rounding your back as your arms straighten.');

add('assisted_pullup', ['Start', 'Pull'], [{ hip: [62, 47], t: 0, leg: [0, -90], toe: -80, hand: [64, -2] }, { hip: [58, 32], t: -8, leg: [4, -90], toe: -80, hand: [64, -2] }], [['line', [88, -8], [88, 90]], ['line', [64, -2], [88, -2]], ['bar', [64, -2]], ['line', ['knee', 0, 5.5], ['knee', 26, 5.5]], ['pad', ['knee', -14, 5.5], ['knee', 6, 5.5]]], [
  'Set the weight. It lifts you, so more weight makes it easier.',
  'Hold the bar a little wider than your shoulders and kneel on the pad.',
  'Pull your shoulders down, then pull until your chin is over the bar.',
  'Lower slowly until your arms are straight.'], 'Bouncing on the pad, or stopping halfway down.');
add('pulldown_close', ['Start', 'Pull'], [{ ...seated, t: -6, hand: [56.2, 18.5] }, { ...seated, t: -14, hand: [56, 42] }], [['seat'], ['cable', [60, -10], 'hand'], ['bar', 'hand'], ['roller', ['knee', -3, -6]]], [
  'Fix a narrow handle to the cable and set the thigh pad so it holds you down.',
  'Sit tall with straight arms, palms facing each other.',
  'Pull the handle to the top of your chest, elbows close to your sides.',
  'Let it rise slowly until your arms are straight.'], 'Leaning far back to use your weight.');
add('tbar_row', ['Start', 'Pull'], [{ hip: [47, 54], t: 58, foot: [54, 87], hand: [68, 65.8] }, { hip: [47, 54], t: 58, foot: [54, 87], hand: [60, 53] }], [['line', [10, 88], ['hand', 15, -6], 'eq-bar'], ['plate', ['hand', 15, -6], 8]], [
  'Stand over the bar with your feet either side and hold the handle.',
  'Push your hips back until your chest faces the floor at about 45°, back flat.',
  'Pull the handle to your stomach, leading with your elbows.',
  'Lower it until your arms are straight.'], 'Standing up to heave the weight, or rounding your back.');
add('backpack_row', ['Start', 'Pull'], [{ hip: [47, 54], t: 58, foot: [54, 87], hand: [68, 65.8] }, { hip: [47, 54], t: 58, foot: [54, 87], hand: [59, 52.5] }], [['bag', 'hand']], [
  'Fill a backpack with books or bottles and close it well. Hold it by the top or the straps.',
  'Push your hips back until your chest faces the floor at about 45°, back flat.',
  'Pull the bag to your stomach and squeeze your shoulder blades together.',
  'Lower it until your arms are straight.'], 'Rounding your back. When it gets easy, add more books.');
add('prone_raise', ['Start', 'Raise'], [{ hip: [50, 84], t: 89, leg: [-90, -88], arm: [86, 88] }, { hip: [50, 84], t: 84, leg: [-90, -88], arm: [112, 114] }], [], [
  'Lie face down with your arms stretched out in front, a little wider than your shoulders.',
  'Point your thumbs up and keep looking at the floor.',
  'Raise your arms as high as you can, squeezing your shoulder blades, and hold for 2 seconds.',
  'Lower slowly.'], 'Lifting your head, or throwing your arms up.');

// ---------- Shoulders ----------
add('ohp_bb', ['Start', 'Press'], [{ ...stand, hand: [63.5, 26], clear: true }, { ...stand, hand: [57, 3.1] }], [['plate', 'hand']], [
  'Hold the bar at your collarbones, hands just outside your shoulders.',
  'Stand tall, stomach and glutes tight.',
  'Press straight up, moving your head back slightly to clear the bar.',
  'Finish with the bar over the middle of your feet, then lower it to your collarbones.'], 'Leaning back to push. If you have to, the weight is too heavy.');
add('ohp_db', ['Start', 'Press'], [{ ...FS, elbow: [81, 49], hand: [81, 37] }, { ...FS, elbow: [74, 28.2], hand: [72, 16.8] }], [['box', 50, 30, 20, 42], ['seat', 'one'], DB2()], [
  'Sit with your back supported and the dumbbells at shoulder height, palms forward.',
  'Tighten your stomach.',
  'Press up until your arms are straight.',
  'Lower until the dumbbells are level with your ears or chin.'], 'Arching your lower back away from the pad.');
add('shoulder_press_m', ['Start', 'Press'], [{ ...seated, t: -4, hand: [57, 38] }, { ...seated, t: -4, hand: [54, 17.5] }], [['seat'], ['back', 4, 34, 1], ['over', 'hand', [84, 44]], ['bar', [84, 44]]], [
  'Set the seat so the handles start level with your shoulders.',
  'Sit with your back flat on the pad.',
  'Press up until your arms are almost straight.',
  'Lower slowly, stopping before the weights touch.'], 'Shrugging your shoulders up to your ears.');
add('arnold_press', ['Start', 'Press'], [{ ...F, elbow: [70.5, 41], hand: [66, 30] }, { ...F, elbow: [74, 15.5], hand: [72, 4.1] }], [DB2()], [
  'Hold the dumbbells in front of your shoulders, palms facing you.',
  'Start to press, turning your palms outwards as your hands pass your face.',
  'Finish with straight arms, palms forward.',
  'Reverse the turn on the way down.'], 'Rushing the turn. Keep it smooth all the way up.');
add('pike_pushup', ['Start', 'Lower'], [{ hip: [49.4, 55.3], t: 133, foot: [30, 84], toe: 40, hand: [87, 87], nod: -10 }, { hip: [55, 61], t: 118, foot: [30, 84], toe: 40, hand: [87, 87], nod: -20 }], [], [
  'Start in a push-up position, then walk your feet in so your hips are high.',
  'Your body should make an upside-down V.',
  'Bend your elbows and lower the top of your head towards the floor between your hands.',
  'Push back up until your arms are straight.'], 'Dropping your hips, which turns it into a normal push-up.');
add('lat_raise_db', ['Start', 'Raise'], [{ ...F, elbow: [74, 40.5], hand: [76, 52] }, { ...F, elbow: [82.5, 27], hand: [94, 27.5] }], [DB2()], [
  'Stand tall with a dumbbell at each side and a slight bend in your elbows.',
  'Raise your arms out to the sides, leading with your elbows.',
  'Stop at shoulder height.',
  'Lower slowly.'], 'Swinging the weights up. Go lighter and take 2 seconds to lower.');
add('lat_raise_cable', ['Start', 'Raise'], [{ ...F, elbow: [73, 40.5], hand: [67, 51], elbowL: [41, 38], handL: [51, 46.5] }, { ...F, elbow: [82.5, 27], hand: [94, 27.5], elbowL: [41, 38], handL: [51, 46.5] }], [['cable', [10, 85], 'hand', 'one']], [
  'Set the pulley at the bottom. Stand side-on and hold the handle in your far hand.',
  'Start with your hand in front of your thigh.',
  'Raise your arm out to the side, up to shoulder height.',
  'Lower slowly. Finish one side, then switch.'], 'Leaning away to help the weight up.');
add('face_pull', ['Start', 'Pull'], [{ ...B, sweep: true, elbow: [73, 27], hand: [64.5, 22] }, { ...B, elbow: [82.2, 26], hand: [76.5, 16] }], [['cable', [60, 12], 'hand']], [
  'Set a rope at about head height. Step back with straight arms.',
  'Pull the rope towards your face, hands moving apart.',
  'Finish with your elbows high and hands beside your ears.',
  'Return slowly.'], 'Leaning back or using too much weight.', 'Seen from behind.');
const bent = { front: true, hip: [60, 55], long: 16, head: [60, 45] };
add('rear_delt_fly', ['Start', 'Raise'], [{ ...bent, elbow: [71, 52.5], hand: [68, 64] }, { ...bent, elbow: [82.5, 41], hand: [93.5, 37] }], [DB2()], [
  'Push your hips back and lean forward until your chest faces the floor.',
  'Let the dumbbells hang under your chest with a slight bend in your elbows.',
  'Raise your arms out to the sides, up to shoulder height.',
  'Lower slowly.'], 'Pulling with your back. Think of pushing your hands out wide.', 'Seen from the front, leaning forward.');
add('band_pull_apart', ['Start', 'Pull apart'], [{ ...F, sweep: true, elbow: [74, 31.5], hand: [67, 30] }, { ...F, elbow: [82.5, 28], hand: [94, 28.5] }], [['band', 'hand', 'handL', 'one']], [
  'Hold the band in front of you at shoulder height, hands shoulder width.',
  'Keep your arms almost straight.',
  'Pull the band apart until it touches your chest.',
  'Return slowly, keeping some tension.'], 'Shrugging your shoulders.');

add('lat_raise_m', ['Start', 'Raise'], [{ ...FS, elbow: [74, 53.5], hand: [73, 65] }, { ...FS, elbow: [83.3, 40], hand: [84.5, 52] }], [['box', 50, 28, 20, 44], ['seat', 'one'], ['over', ['elbow', 3.5, -5], ['elbow', 3.5, 5], 'eq-pad']], [
  'Set the seat so the pivots line up with your shoulders.',
  'Sit with your arms against the pads and your elbows bent.',
  'Push your elbows out and up to shoulder height.',
  'Lower slowly, stopping before the weights touch.'], 'Shrugging your shoulders up to your ears.');
add('rear_delt_m', ['Start', 'Open'], [{ ...FS, sweep: true, back: true, elbow: [75.5, 48], hand: [63.5, 46] }, { ...FS, back: true, elbow: [82, 42], hand: [92, 37] }], [['box', 50, 22, 20, 50], ['line', ['hand', 0, -9], ['hand', 0, 7]]], [
  'Sit facing the pad with your chest against it and the handles at shoulder height.',
  'Hold the handles with a slight bend in your elbows.',
  'Open your arms wide until they\'re level with your body.',
  'Return slowly, stopping before the weights touch.'], 'Letting your chest come off the pad.', 'Seen from behind.');
add('pike_pushup_up', ['Start', 'Lower'], [{ hip: [60.3, 44], t: 140, foot: [32, 63.5], toe: 40, hand: [82, 87], nod: -10 }, { hip: [64.3, 55.2], t: 140, foot: [32, 63.5], toe: 40, hand: [82, 87], nod: -20 }], [['box', 13, 69, 28, 21.5]], [
  'Put your feet on a sturdy chair or step and your hands on the floor.',
  'Walk your hands back until your hips are high and your body makes an upside-down V.',
  'Bend your elbows and lower the top of your head towards the floor.',
  'Push back up until your arms are straight.'], 'Dropping your hips. Use a lower step if it\'s too much.');

// ---------- Biceps ----------
const curl = { ...stand, arm: [2, 12] }, curled = { ...stand, arm: [10, 142] };
const curlSteps = (hold) => [hold, 'Keep your elbows close to your sides.', 'Curl up towards your shoulders without moving your upper arms.', 'Lower slowly until your arms are straight.'];
add('curl_bb', ['Start', 'Curl'], [curl, curled], [['plate', 'hand', 5.5]], curlSteps('Stand tall and hold the bar at your thighs, palms forward, hands shoulder width. A straight bar or an EZ bar both work.'), 'Swinging your hips to lift the bar.');
add('curl_db', ['Start', 'Curl'], [curl, curled], [['dbe', 'hand']], curlSteps('Stand tall with a dumbbell in each hand, palms forward.'), 'Letting your elbows drift forward.');
add('incline_curl', ['Start', 'Curl'], [{ hip: [58, 67], t: -40, foot: [77, 87], arm: [0, 4] }, { hip: [58, 67], t: -40, foot: [77, 87], arm: [6, 138] }], [RAISED, ['dbe', 'hand']], [
  'Set the bench to about 50° and sit back with your arms hanging straight down.',
  'Turn your palms forward.',
  'Curl the dumbbells up, keeping your upper arms still.',
  'Lower all the way to feel the stretch.'], 'Lifting your shoulders off the bench.');
add('hammer_curl', ['Start', 'Curl'], [curl, curled], [['db', 'hand', 0]], curlSteps('Stand tall with a dumbbell or kettlebell in each hand, palms facing each other.'), 'Turning your wrists. Keep your thumbs on top.');
add('cable_curl', ['Start', 'Curl'], [curl, curled], [['cable', [102, 86], 'hand'], ['bar', 'hand']], curlSteps('Set the pulley at the bottom. Hold the bar with palms up and step back.'), 'Leaning back as you curl.');
add('preacher_m', ['Start', 'Curl'], [{ hip: [42, 66], t: 10, foot: [58, 87], arm: [48, 52] }, { hip: [42, 66], t: 10, foot: [58, 87], arm: [48, 168] }], [['seat'], ['line', [61, 60], [61, 90]], ['pad', [53, 51], [65, 63]], ['bar', 'hand']], [
  'Set the seat so your upper arms rest flat on the pad.',
  'Hold the handles with palms up.',
  'Curl up as far as you can.',
  'Lower slowly until your arms are almost straight.'], 'Dropping the weight at the bottom, where your elbows are most exposed.');
add('band_curl', ['Start', 'Curl'], [curl, curled], [['band', ['foot', 3, 2], 'hand']], curlSteps('Stand on the middle of the band and hold the ends, palms forward.'), 'Letting the band snap back down.');

add('rope_curl', ['Start', 'Curl'], [curl, curled], [['cable', [102, 86], 'hand'], ['over', ['hand', -1, -5], ['hand', 1, 5], 'eq-bar']], curlSteps('Set the pulley at the bottom. Hold the rope with palms facing each other and step back.'), 'Leaning back as you curl.');
add('preacher_curl', ['Start', 'Curl'], [{ hip: [42, 66], t: 10, foot: [58, 87], arm: [48, 52] }, { hip: [42, 66], t: 10, foot: [58, 87], arm: [48, 168] }], [['seat'], ['line', [61, 60], [61, 90]], ['pad', [53, 51], [65, 63]], ['plate', 'hand', 5]], [
  'Set the seat so your upper arms rest flat on the pad. A straight bar or an EZ bar both work.',
  'Hold the bar with palms up, hands shoulder width.',
  'Curl up as far as you can, keeping your upper arms on the pad.',
  'Lower slowly until your arms are almost straight.'], 'Dropping the weight at the bottom, where your elbows are most exposed.');
add('reverse_curl', ['Start', 'Curl'], [curl, curled], [['plate', 'hand', 5.5]], curlSteps('Stand tall and hold the bar at your thighs, palms facing back. A straight bar or an EZ bar both work.'), 'Letting your wrists bend. Start lighter than your usual curl.');
add('backpack_curl', ['Start', 'Curl'], [curl, curled], [['bag', 'hand']], curlSteps('Fill a backpack with books or bottles and hold it by the top with both hands, palms up.'), 'Swinging your hips. When it gets easy, add more books.');

// ---------- Triceps ----------
add('cgbp', ['Start', 'Lower'], [{ ...flat, hand: [38, 35.3] }, { ...flat, hand: [47, 51] }], [BENCH, ['plate', 'hand']], [
  'Lie as for a bench press, but with your hands shoulder width apart.',
  'Hold the bar above your shoulders with straight arms.',
  'Lower it to the bottom of your chest, elbows close to your sides.',
  'Press back up until your arms are straight.'], 'Gripping too narrow, which strains your wrists.');
add('bench_dip', ['Start', 'Lower'], [{ hip: [52, 58], t: 0, foot: [70, 87], hand: [43, 56.5] }, { hip: [51, 73], t: 2, foot: [70, 87], hand: [43, 56.5] }], [['pad', [22, 61], [44, 61]], ['line', [33, 61], [33, 90]]], [
  'Sit on the edge of a bench with your hands beside your hips.',
  'Slide off, feet flat and knees bent.',
  'Lower until your elbows are at about 90°, keeping your back close to the bench.',
  'Push up until your arms are straight.'], 'Going too deep. Stop if your shoulders pinch.');
add('skull_bb', ['Start', 'Lower'], [{ ...flat, arm: [180, 180] }, { ...flat, arm: [192, 285] }], [BENCH, ['plate', 'hand', 5]], [
  'Lie on a bench and hold the bar above your shoulders, hands shoulder width. A straight bar or an EZ bar both work.',
  'Keep your upper arms still and bend only your elbows.',
  'Lower the bar towards the top of your forehead.',
  'Straighten your arms.'], 'Letting your elbows flare out. Start light.');
add('oh_ext_db', ['Start', 'Lower'], [{ ...stand, arm: [180, 180] }, { ...stand, arm: [174, 305] }], [['db', 'hand', 90]], [
  'Hold one dumbbell or kettlebell overhead with both hands, arms straight.',
  'Keep your elbows pointing forward and your stomach tight.',
  'Lower it behind your head.',
  'Straighten your arms.'], 'Arching your lower back.');
const down = { hip: [52, 52.5], t: 8, foot: [54, 87] };
add('pushdown', ['Start', 'Push down'], [{ ...down, arm: [6, 122] }, { ...down, arm: [4, 14] }], [['cable', [74, -10], 'hand'], ['bar', 'hand']], [
  'Set the pulley high and hold the bar or rope with your elbows at your sides.',
  'Lean forward slightly.',
  'Push down until your arms are straight and pause.',
  'Let your hands rise until your forearms are just above level.'], 'Letting your elbows drift forward and back.');
const lean = { hip: [52, 55], t: 24, foot: [66, 87], foot2: [36, 85], toe2: 60 };
add('oh_ext_cable', ['Start', 'Extend'], [{ ...lean, arm: [146, 262] }, { ...lean, arm: [138, 134] }], [['cable', [8, 34], 'hand']], [
  'Set the pulley at head height or above. Hold the rope behind your head and face away.',
  'Step one foot forward and lean slightly.',
  'Straighten your arms forwards and up.',
  'Bend slowly until you feel a stretch.'], 'Moving your upper arms. Only your elbows should bend.');
add('diamond_pushup', ['Start', 'Lower'], [{ ...plankTop, hand: [71, 87] }, { ...plankLow, hand: [71, 87] }], [], [
  'Put your hands under your chest, thumbs and fingers touching to make a diamond.',
  'Hold a straight line from head to heels.',
  'Lower your chest to your hands, elbows close to your sides.',
  'Push up until your arms are straight.'], 'Flaring your elbows. Drop to your knees if it\'s too hard.');
add('band_pushdown', ['Start', 'Push down'], [{ ...down, arm: [6, 122] }, { ...down, arm: [4, 14] }], [['band', [74, -12], 'hand']], [
  'Fix the band above you, for example over a door or bar.',
  'Hold it with your elbows at your sides.',
  'Push down until your arms are straight and pause.',
  'Let your hands rise slowly.'], 'Letting your elbows drift forward and back.');

add('dips', ['Start', 'Lower'], [{ hip: [53, 49.6], t: 5, leg: [10, -75], hand: [56, 50] }, { hip: [50.8, 60.7], t: 22, leg: [22, -80], hand: [56, 50] }], [['line', [34, 53], [80, 53], 'eq-bar'], ['line', [37, 53], [37, 90]], ['line', [77, 53], [77, 90]]], [
  'Hold the bars and push up until your arms are straight.',
  'Lean forward slightly and bend your knees behind you.',
  'Lower until your elbows are at about 90°.',
  'Push back up until your arms are straight.'], 'Going too deep, or letting your shoulders rise to your ears.');

// ---------- Forearms ----------
// Sitting, forearms along the thighs, so only the wrists move.
const rest = { hip: [50, 66], t: 32, foot: [66, 87], arm: [-19.4, 77] };
const wristUp = [{ ...rest, palm: 20 }, { ...rest, palm: 150 }];
const SEAT = ['seat'];
add('wrist_curl', ['Start', 'Curl'], wristUp, [SEAT, ['plate', 'palm', 5.5]], [
  'Sit on a bench with your forearms along your thighs and your hands past your knees, palms up. A straight bar or an EZ bar both work.',
  'Let the bar pull your hands down.',
  'Curl your wrists up as far as they go, keeping your forearms still.',
  'Lower slowly.'], 'Lifting your forearms off your legs. Start light: these are small muscles.');
add('reverse_wrist_curl', ['Start', 'Raise'], [{ ...rest, palm: 25 }, { ...rest, palm: 135 }], [SEAT, ['dbe', 'palm']], [
  'Sit with a dumbbell in each hand, forearms along your thighs and hands past your knees, palms down.',
  'Let your hands hang.',
  'Raise the backs of your hands towards you, keeping your forearms still.',
  'Lower slowly.'], 'Going too heavy. You can lift much less this way than palms up.');
add('farmer_hold', ['Hold'], [{ ...F, elbow: [74.5, 40.5], hand: [76, 52] }], [['dbe', 'hand']], [
  'Stand tall with a heavy dumbbell in each hand, arms by your sides.',
  'Pull your shoulders back and tighten your stomach.',
  'Grip hard and stand still, breathing normally.',
  'Hold for the time shown, then put them down with a flat back.'], 'Letting your shoulders round, or waiting until your grip gives way.');
add('dead_hang', ['Hold'], [{ ...hung(47.5), elbow: [72.6, 9.8], hand: [75, -2] }], [['line', [26, -2], [94, -2], 'eq-bar', 'one']], [
  'Hang from the bar with palms facing away, hands just wider than your shoulders.',
  'Pull your shoulders down a little, away from your ears.',
  'Keep your body still and breathe.',
  'Hold for the time shown, then step down. Rest your toes on something if it\'s too much.'], 'Dropping off the bar. Step down before your grip goes.', 'Seen from behind.');
add('backpack_wrist_curl', ['Start', 'Curl'], wristUp, [SEAT, ['bag', 'palm']], [
  'Fill a backpack with books or bottles. Sit with your forearms along your thighs and hold it by the top with both hands, palms up.',
  'Let the bag pull your hands down.',
  'Curl your wrists up as far as they go, keeping your forearms still.',
  'Lower slowly.'], 'Lifting your forearms off your legs. When it gets easy, add more books.');

// ---------- Quads ----------
add('squat_bb', ['Start', 'Lower'], [{ ...stand, hip: [54, 52.5], t: 6, arm: [-30, 146] }, { hip: [40, 70], t: 38, foot: [56, 87], arm: [-60, 112] }], [['plate', ['sh', -3.5, -1.5], 7.5]], [
  'Rest the bar across your upper back, not your neck. Feet shoulder width, toes slightly out.',
  'Take a breath and tighten your stomach.',
  'Sit down and back until your thighs are about level with the floor.',
  'Drive up through your whole foot.'], 'Knees caving in, or heels lifting. Set the safety bars just below your lowest point.');
add('front_squat', ['Start', 'Lower'], [{ ...stand, t: 2, arm: [80, 252] }, { hip: [43, 71], t: 18, foot: [56, 87], arm: [80, 252] }], [['plate', ['sh', 4.5, -1.5], 7.5]], [
  'Rest the bar on the front of your shoulders, elbows pointing forward.',
  'Feet shoulder width, toes slightly out.',
  'Sit straight down, keeping your chest and elbows high.',
  'Drive up through your whole foot.'], 'Dropping your elbows, which makes the bar roll forward.');
add('hack_squat', ['Start', 'Lower'], [{ hip: [56, 55], t: -20, foot: [73, 84], toe: 100, arm: [30, 160] }, { hip: [61.5, 70], t: -20, foot: [73, 84], toe: 100, arm: [30, 160] }], [['pad', ['hip', -5.5, 6], ['sh', -5.5, -6]], ['line', [66, 87.5], [86, 84.5]], ['line', [34, -4], [64, 82]]], [
  'Stand on the platform with your back flat on the pad, shoulders under the supports.',
  'Feet shoulder width, slightly in front of you.',
  'Release the handles and lower until your thighs are about level with the platform.',
  'Push up without locking your knees hard.'], 'Letting your lower back curl off the pad.');
const press = { hip: [44, 74], t: -48, hand: [45, 73] };
add('leg_press', ['Start', 'Lower'], [{ ...press, foot: [69, 50.5], toe: 210 }, { ...press, foot: [58, 60], toe: 210 }], [['back', -3, 36], ['over', ['foot', 5, 5], ['foot', -7, -11], 'eq-bar'], ['line', ['foot', 0, -2], ['foot', 18, -18]]], [
  'Sit with your back and hips flat on the pads, feet shoulder width on the plate.',
  'Straighten your legs and release the safety.',
  'Lower until your knees are at about 90°.',
  'Push back through your whole foot, without locking your knees.'], 'Going so deep that your hips roll off the pad.');
add('goblet_squat', ['Start', 'Lower'], [{ ...stand, hand: [64, 34] }, { hip: [43, 71], t: 20, foot: [56, 87], hand: [60, 53] }], [['db', ['hand', 1, 2], 90]], [
  'Hold one dumbbell or kettlebell against your chest with both hands.',
  'Feet shoulder width, toes slightly out.',
  'Sit down between your knees until your thighs are about level with the floor.',
  'Drive up through your whole foot.'], 'Letting the weight pull you forward.');
add('split_squat_db', ['Start', 'Lower'], [{ hip: [55, 54], t: 6, foot: [64, 87], foot2: [31, 66], toe2: -60, arm: [0, 0] }, { hip: [52, 69], t: 12, foot: [64, 87], foot2: [31, 66], toe2: -60, arm: [0, 0] }], [['pad', [14, 71], [34, 71]], ['line', [24, 71], [24, 90]], DB2()], [
  'Stand a long step in front of a bench and rest the top of your back foot on it.',
  'Hold a dumbbell or kettlebell in each hand.',
  'Lower straight down until your back knee is just above the floor.',
  'Push up through your front foot. Finish one side, then switch.'], 'Standing too close to the bench. Your front heel should stay down.');
const lunge = { hip: [53, 68], t: 4, foot: [70, 87], foot2: [32, 82], toe2: 35 };
// The back foot stays where it was, and the front one steps.
add('lunge_db', ['Start', 'Step and lower'], [{ hip: [31, 52.3], t: 0, foot: [30.5, 87], foot2: [29.5, 86.2], arm: [0, 0] }, { ...lunge, arm: [0, 0] }], [DB2()], [
  'Stand tall with a dumbbell or kettlebell in each hand.',
  'Take a long step forward.',
  'Lower until both knees are at about 90°, back knee just above the floor.',
  'Push through your front foot and step straight into the next lunge.'], 'Taking short steps, which pushes your front knee too far forward.');
add('lunge_bb', ['Start', 'Step and lower'], [{ hip: [31, 52.3], t: 0, foot: [30.5, 87], foot2: [29.5, 86.2], arm: [-30, 146] }, { ...lunge, arm: [-28, 148] }], [['plate', ['sh', -3.5, -1.5], 7.5]], [
  'Rest the bar across your upper back, as for a squat.',
  'Take a long step forward.',
  'Lower until both knees are at about 90°, back knee just above the floor.',
  'Push through your front foot to stand up. Finish one side, then switch.'], 'Letting your front knee cave in. Get steady with dumbbells first.');
add('step_up', ['Start', 'Step up'], [{ hip: [50, 54], t: 12, foot: [70, 68], foot2: [44, 87], arm: [0, 0] }, { hip: [70, 34], t: 2, foot: [70, 68], foot2: [66, 68], arm: [0, 0] }], [['box', 58, 71, 32, 19.5], DB2()], [
  'Stand facing a sturdy bench or box at about knee height, with a weight in each hand if you use them.',
  'Put one whole foot on it.',
  'Push through that foot to stand up on the box.',
  'Lower slowly with the same leg. Finish one side, then switch.'], 'Pushing off the back foot. Let the top leg do the work.');
add('leg_ext', ['Start', 'Extend'], [{ hip: [44, 64], t: -10, leg: [88, 4], hand: [47, 62] }, { hip: [44, 64], t: -10, leg: [88, 86], hand: [47, 62] }], [['back', 4, 34, 1], ['line', [50, 71], [50, 90]], ['pad', [40, 71.5], [58, 71.5]], ['roller', ['foot', 2.5, -3.5]]], [
  'Set the seat so your knees line up with the pivot and the pad sits on your lower shins.',
  'Hold the handles and sit back.',
  'Straighten your legs and squeeze your thighs for a second.',
  'Lower slowly.'], 'Kicking the weight up.');
add('split_squat_bw', ['Start', 'Lower'], [{ hip: [52, 55.5], t: 2, foot: [66, 87], foot2: [36, 83], toe2: 40, hand: [54, 51] }, { hip: [52, 69], t: 4, foot: [66, 87], foot2: [36, 83], toe2: 40, hand: [55, 65] }], [], [
  'Stand with one foot a long step in front of the other, back heel up.',
  'Put your hands on your hips.',
  'Lower straight down until your back knee is just above the floor.',
  'Push up through your front foot. Finish one side, then switch.'], 'Leaning forward over your front knee.');

add('smith_squat', ['Start', 'Lower'], [{ ...stand, hip: [54, 52.5], t: 6, arm: [-30, 146] }, { hip: [40.7, 70], t: 38, foot: [57, 87], arm: [-60, 112] }], [['line', [52.8, -6], [52.8, 90]], ['plate', ['sh', -3.5, -1.5], 7.5]], [
  'Rest the bar across your upper back, feet shoulder width and slightly in front of you.',
  'Turn the bar to unhook it. Set the safety stops just below your lowest point.',
  'Sit down until your thighs are about level with the floor.',
  'Drive up through your whole foot. Turn the bar to hook it back.'], 'Knees caving in, or heels lifting.');
add('squat_bw', ['Start', 'Lower'], [{ ...stand, arm: [6, 14] }, { hip: [41, 71], t: 32, foot: [56, 87], arm: [86, 92] }], [], [
  'Stand with your feet shoulder width, toes slightly out.',
  'Sit down and back, raising your arms in front for balance.',
  'Stop when your thighs are about level with the floor.',
  'Drive up through your whole foot.'], 'Knees caving in, or heels lifting. Sit to a chair if you need to.');
add('lunge_rev_bw', ['Start', 'Step back'], [{ hip: [71, 52.3], t: 0, foot: [70, 87], foot2: [72.4, 86.2], hand: [72, 50.5] }, { ...lunge, hand: [56, 64.5] }], [], [
  'Stand tall with your hands on your hips.',
  'Take a long step back with one foot.',
  'Lower until both knees are at about 90°, back knee just above the floor.',
  'Push through your front foot to stand up. Finish one side, then switch.'], 'Taking a short step, which pushes your front knee forward.');
add('wall_sit', ['Hold'], [{ hip: [43, 69], t: 0, foot: [61, 87], arm: [4, 14] }], [['box', 27, 12, 10, 78.5]], [
  'Stand with your back flat against a wall and your feet a long step in front.',
  'Slide down until your thighs are level with the floor.',
  'Keep your knees above your ankles and your back on the wall.',
  'Hold for the time shown, and keep breathing.'], 'Resting your hands on your knees. Sit a little higher if it\'s too hard.');

// ---------- Hamstrings ----------
add('deadlift', ['Start', 'Stand up'], [{ hip: [42, 67], t: 58, foot: [55, 87], hand: [61, 78] }, { ...stand, hand: [60, 52] }], [['plate', 'hand', 10]], [
  'Stand with the bar over the middle of your feet, feet hip width.',
  'Push your hips back, bend your knees and grip just outside your legs. Back flat, chest up.',
  'Push the floor away, keeping the bar close to your legs.',
  'Stand tall, then push your hips back to lower it.'], 'Rounding your back, or jerking the bar off the floor.');
const rdl = ['Stand tall and hold the weight at your thighs, feet hip width.', 'Keep a slight bend in your knees.', 'Push your hips straight back, sliding the weight down your legs until you feel a stretch behind your thighs.', 'Drive your hips forward to stand up.'];
add('rdl_bb', ['Start', 'Hinge'], [{ ...stand, hand: [59, 52.3] }, { ...hinge, hand: [62.8, 71.8] }], [['plate', 'hand']], rdl, 'Rounding your back to reach lower. Stop when your hips stop moving back.');
add('rdl_db', ['Start', 'Hinge'], [{ ...stand, hand: [60, 52] }, { ...hinge, hand: [62.8, 71.8] }], [['dbe', 'hand']], rdl, 'Letting the dumbbells drift away from your legs.');
add('sl_rdl_db', ['Start', 'Hinge'], [{ ...stand, hand: [60, 52] }, { hip: [48, 54], t: 80, foot: [55, 87], foot2: [14, 49], toe2: 10, hand: [70, 74] }], [['dbe', 'hand']], [
  'Stand on one leg with a slight bend in the knee, a dumbbell or kettlebell in each hand.',
  'Push your hips back and let your free leg rise behind you.',
  'Stop when your body and back leg are close to level.',
  'Drive your hips forward to stand. Finish one side, then switch.'], 'Twisting your hips open. Hold a wall if balance is the limit.');
add('good_morning', ['Start', 'Hinge'], [{ ...stand, t: 3, arm: [-30, 146] }, { ...hinge, t: 66, arm: [-93, 83] }], [['plate', ['sh', -3, -2.5], 6.5]], [
  'Rest a light bar across your upper back, feet hip width.',
  'Keep a slight bend in your knees and your stomach tight.',
  'Push your hips back until your chest is close to level with the floor.',
  'Drive your hips forward to stand up.'], 'Rounding your back. Start much lighter than you squat.');
const prone = { hip: [50, 60], t: 90, hand: [80, 71] };
add('lying_leg_curl', ['Start', 'Curl'], [{ ...prone, leg: [-88, -86] }, { ...prone, leg: [-88, -196] }], [['pad', [38, 67.5], [82, 67.5]], ['line', [60, 68], [60, 90]], ['roller', ['foot', 2, -4]]], [
  'Lie face down with your knees just off the pad and the roller above your heels.',
  'Hold the handles and press your hips into the bench.',
  'Curl your heels towards your glutes.',
  'Lower slowly.'], 'Lifting your hips off the pad.');
add('seated_leg_curl', ['Start', 'Curl'], [{ hip: [44, 64], t: -10, leg: [88, 80], hand: [50, 62] }, { hip: [44, 64], t: -10, leg: [88, -14], hand: [50, 62] }], [['back', 4, 34, 1], ['line', [50, 71], [50, 90]], ['pad', [40, 71.5], [55, 71.5]], ['roller', ['knee', -4, -6.5]], ['roller', ['foot', -3, 1]]], [
  'Set the machine so your knees line up with the pivot, one pad on your thighs and one behind your ankles.',
  'Sit back and hold the handles.',
  'Pull your heels down and under you.',
  'Return slowly until your legs are almost straight.'], 'Letting the weight snap your legs back up.');
add('nordic_curl', ['Start', 'Lower'], [{ hip: [46, 68], t: 0, leg: [0, -90], toe: -60, arm: [30, 100] }, { hip: [61, 74.5], t: 52, leg: [-54, -90], toe: -60, arm: [40, 70] }], [['roller', ['foot', 2, -4]]], [
  'Kneel on something soft and fix your ankles under something solid.',
  'Keep a straight line from knees to head.',
  'Lean forward as slowly as you can.',
  'Catch yourself with your hands and push back up to the start.'], 'Bending at the hips. This is hard, so begin with a small range.');
add('band_leg_curl', ['Start', 'Curl'], [{ hip: [50, 84], t: 88, leg: [-90, -88], arm: [84, 90] }, { hip: [50, 84], t: 88, leg: [-90, -190], arm: [84, 90] }], [['band', [6, 84], 'foot']], [
  'Fix the band low behind you and loop it around your ankles.',
  'Lie face down with your legs straight.',
  'Curl your heels towards your glutes.',
  'Lower slowly.'], 'Letting the band pull your legs straight.');

add('trap_bar_dl', ['Start', 'Stand up'], [{ hip: [43, 71], t: 45, foot: [55, 87], hand: [58, 78] }, { ...stand, arm: [2, 2] }], [['plate', 'hand', 10]], [
  'Stand in the middle of the bar, feet hip width.',
  'Push your hips back, bend your knees and hold the handles at your sides. Back flat, chest up.',
  'Push the floor away and stand tall.',
  'Push your hips back and bend your knees to lower it.'], 'Rounding your back, or jerking the bar off the floor.');
add('back_ext', ['Start', 'Lower'], [{ hip: [56, 57], t: 39, foot: [34, 84], toe: 125, arm: [-4, 161] }, { hip: [56, 57], t: 118, foot: [34, 84], toe: 125, arm: [-83, 82] }], [['pad', [54.5, 70.5], [62.5, 61.5]], ['line', [58.5, 66], [58.5, 90]], ['line', [31, 90], [43, 87], 'eq-bar'], ['roller', ['foot', -4, -3.5]]], [
  'Set the pad just below your hips so you can bend forward freely. Hook your heels under the rollers.',
  'Cross your arms over your chest, body straight.',
  'Bend forward at the hips with a flat back until you feel a stretch behind your thighs.',
  'Squeeze your glutes to come back up, and stop when your body is straight.'], 'Leaning back at the top.');
add('hinge_sl_bw', ['Start', 'Hinge'], [{ ...stand, arm: [6, 14] }, { hip: [48, 54], t: 78, foot: [55, 87], foot2: [14, 49], toe2: 10, arm: [22, 30] }], [], [
  'Stand on one leg with a slight bend in the knee.',
  'Push your hips back and let your free leg rise behind you.',
  'Reach towards the floor until your body and back leg are close to level.',
  'Drive your hips forward to stand. Finish one side, then switch.'], 'Twisting your hips open. Touch a wall if balance is the limit.');
add('slide_curl', ['Start', 'Slide out'], [{ hip: [53, 71], t: -127, foot: [73, 87], arm: [88, 90], nod: 37 }, { hip: [57, 79.5], t: -105, foot: [89, 87], arm: [88, 90], nod: 15 }], [['line', ['foot', -4, 3.4], ['foot', 8, 3.4], 'eq-band']], [
  'Lie on your back on a smooth floor with your heels on a towel, or wear socks. Lift your hips.',
  'Slide your heels away slowly until your legs are almost straight.',
  'Keep your hips off the floor the whole time.',
  'Pull your heels back towards you.'], 'Dropping your hips. If you can\'t pull back in yet, only do the slow slide out.');

// ---------- Glutes ----------
const thrustA = { hip: [52, 79], t: -48, foot: [74, 87], hand: [49, 73] }, thrustB = { hip: [58, 63], t: -88, foot: [74, 87], hand: [55, 57] };
const thrust = (hold) => ['Sit on the floor with your upper back against a bench.', hold, 'Push through your heels to lift your hips until your body is level from knees to shoulders.', 'Squeeze your glutes for a second, then lower.'];
add('hip_thrust_bb', ['Start', 'Lift'], [thrustA, thrustB], [['pad', [16, 71.5], [36, 71.5]], ['line', [26, 71], [26, 90]], ['plate', ['hip', 1, -7.5], 6.5]], thrust('Roll a padded bar over your hips and plant your feet flat, shoulder width.'), 'Arching your lower back at the top. Keep your ribs down and chin tucked.');
add('hip_thrust_db', ['Start', 'Lift'], [thrustA, thrustB], [['pad', [16, 71.5], [36, 71.5]], ['line', [26, 71], [26, 90]], ['dbe', ['hip', 1, -8]]], thrust('Rest a dumbbell across your hips, hold it in place and plant your feet flat.'), 'Arching your lower back at the top.');
add('kb_swing', ['Hinge', 'Swing'], [{ ...hinge, hip: [44, 57], t: 68, hand: [51, 66] }, { ...stand, hand: [79, 35] }], [['kb', 'hand']], [
  'Stand with feet shoulder width and the weight in front of you, held with both hands.',
  'Push your hips back and swing it between your legs, back flat.',
  'Snap your hips forward to swing it up to chest height.',
  'Let it fall back and go straight into the next rep.'], 'Lifting with your arms or squatting. The power comes from your hips.');
add('sumo_dl', ['Start', 'Stand up'], [{ ...F, hip: [60, 70], long: 20, knee: [77, 72], foot: [79.5, 87], elbow: [68, 63], hand: [66, 76] }, { ...F, hip: [60, 55], knee: [71.5, 70], foot: [79.5, 87], elbow: [69.5, 44], hand: [66, 56] }], [['over', ['hand', 0, 1], ['hand', -13, 1], 'eq-bar'], ['over', ['hand', 0, 1], ['hand', 40, 1], 'eq-bar'], ['over', ['hand', 34, -8], ['hand', 34, 10], 'eq-side']], [
  'Stand with your feet wide, toes turned out, bar over the middle of your feet.',
  'Grip the bar inside your knees, back flat, chest up.',
  'Push the floor apart with your feet and stand up.',
  'Lower the bar by bending your knees and hips together.'], 'Letting your knees cave in.');
add('glute_bridge', ['Start', 'Lift'], [{ hip: [53, 82.5], t: -91, foot: [73, 87], arm: [76, 90] }, { hip: [53, 71], t: -127, foot: [73, 87], arm: [88, 90], nod: 37 }], [], [
  'Lie on your back with your knees bent and feet flat, close to your hips.',
  'Rest your arms by your sides.',
  'Push through your heels to lift your hips until your body is straight from knees to shoulders.',
  'Squeeze your glutes for a second, then lower.'], 'Arching your lower back to get higher.');
add('sl_glute_bridge', ['Start', 'Lift'], [{ hip: [53, 82.5], t: -91, foot: [73, 87], arm: [76, 90], foot2: [80, 62], toe2: 150 }, { hip: [53, 71], t: -127, foot: [73, 87], arm: [88, 90], nod: 37, foot2: [80, 49], toe2: 150 }], [], [
  'Lie on your back with one foot flat and the other leg straight out.',
  'Rest your arms by your sides.',
  'Push through the planted heel to lift your hips.',
  'Keep both hips level, then lower. Finish one side, then switch.'], 'Letting one hip drop.');
add('cable_kickback', ['Start', 'Kick back'], [{ hip: [54, 53], t: 24, leg: [6, -6], foot2: [58, 87], hand: [84, 39] }, { hip: [54, 53], t: 24, leg: [-38, -46], foot2: [58, 87], hand: [84, 39] }], [['line', [86, 8], [86, 90]], ['cable', [86, 86], 'foot']], [
  'Set the pulley at the bottom and strap it around one ankle.',
  'Hold the frame and lean forward slightly.',
  'Push your leg straight back and squeeze your glute.',
  'Return slowly. Finish one side, then switch.'], 'Arching your lower back to kick higher.');
add('hip_abd_m', ['Start', 'Push out'], [{ ...FS, knee: [64, 69], foot: [64.5, 86], elbow: [76, 53], hand: [73, 64] }, { ...FS, knee: [77, 68], foot: [76, 85], elbow: [76, 53], hand: [73, 64] }], [['box', 50, 28, 20, 44], ['seat', 'one'], ['over', ['knee', 5, -4], ['knee', 5, 5], 'eq-pad']], [
  'Sit with your back against the pad and the pads on the outside of your knees.',
  'Hold the handles.',
  'Push your knees apart as far as is comfortable and pause.',
  'Return slowly, without letting the weights touch.'], 'Letting the weight pull your knees back together.');
const crab = { ...F, hip: [60, 56], elbow: [78, 42.5], hand: [69, 51.5] };
add('band_walk', ['Start', 'Step out'], [{ ...crab, knee: [67, 72], foot: [66, 87] }, { ...crab, hip: [63, 56], elbow: [81, 42.5], hand: [72, 51.5], knee: [77, 71], foot: [81, 87], kneeL: [54, 72], footL: [54, 87] }], [['band', ['foot', 0, -4], ['footL', 0, -4], 'one']], [
  'Loop the band around your ankles, or above your knees to make it easier.',
  'Stand with feet hip width and bend your knees slightly.',
  'Take a wide step to the side, keeping tension in the band.',
  'Bring the other foot in slowly. Do all your steps one way, then go back.'], 'Letting your knees cave in, or rocking side to side.');

add('hip_thrust_m', ['Start', 'Lift'], [thrustA, thrustB], [['pad', [16, 71.5], [36, 71.5]], ['line', [26, 71], [26, 90]], ['line', ['hip', 6, -8], [100, 74]], ['line', [100, 74], [100, 90]], ['over', ['hip', -6, -8], ['hip', 8, -8], 'eq-pad']], [
  'Sit with your upper back against the pad and the belt or pad across your hips.',
  'Plant your feet flat, shoulder width, and release the safety.',
  'Push through your heels to lift your hips until your body is level from knees to shoulders.',
  'Squeeze your glutes for a second, then lower.'], 'Arching your lower back at the top.');
add('side_leg_raise', ['Start', 'Raise'], [{ ...F, elbowL: [48, 15], handL: [56, 9], elbow: [73, 40], hand: [64, 47], turn: [-90, 24.5] }, { ...F, elbowL: [48, 15], handL: [56, 9], elbow: [73, 40], hand: [64, 47], knee: [77, 65.5], foot: [88, 78.5], kneeL: [54.8, 70.3], footL: [54.4, 87.3], turn: [-90, 24.5] }], [], [
  'Lie on your side with your legs straight and your head on your arm.',
  'Keep your top hip above the bottom one, toes pointing forward.',
  'Raise your top leg to about 45° and pause.',
  'Lower slowly. Finish one side, then switch.'], 'Rolling back to lift higher.');

// ---------- Calves ----------
const heelLow = { hip: [56, 49.5], t: 0, foot: [55, 84], toe: 112 }, heelHigh = { hip: [56, 41.5], t: 0, foot: [57, 76.2], toe: 46 };
const STEP = ['box', 57, 83.5, 16, 7];
const calf = (hold) => [hold, 'Let your heels drop until you feel a stretch.', 'Push up onto your toes as high as you can and pause.', 'Lower slowly.'];
add('calf_standing_m', ['Stretch', 'Raise'], [{ ...heelLow, hand: [64, 31] }, { ...heelHigh, hand: [64, 23] }], [STEP, ['over', ['sh', -6, -4], ['sh', 24, -4], 'eq-pad'], ['line', [82, -8], [82, 90]]], calf('Stand with the balls of your feet on the step and the pads on your shoulders, knees almost straight.'), 'Bouncing at the bottom.');
add('calf_seated', ['Stretch', 'Raise'], [{ hip: [44, 66], t: 2, foot: [61, 83.5], toe: 112, hand: [58, 57] }, { hip: [44, 66], t: 2, foot: [62.5, 76.5], toe: 46, hand: [58, 53] }], [['seat'], ['box', 63, 83.5, 14, 7], ['roller', ['knee', -2, -5.5]], ['line', ['knee', 0, -5.5], [92, 62]], ['line', [92, 62], [92, 90]]], calf('Sit with the balls of your feet on the step and the pad on your lower thighs.'), 'Using a short, quick range. Go all the way down and up.');
add('calf_leg_press', ['Stretch', 'Push'], [{ ...press, foot: [66, 48], toe: 190 }, { ...press, foot: [66, 48], toe: 150 }], [['back', -3, 36], ['over', ['toe', 5, 8], ['toe', -6, -9], 'eq-bar'], ['line', ['toe', 1, -1], ['toe', 16, -16]]], [
  'Sit in the leg press with only the balls of your feet on the bottom of the plate.',
  'Straighten your legs, keeping a slight bend in your knees.',
  'Let your toes come back towards you until you feel a stretch.',
  'Push the plate away with your toes and pause.'], 'Taking the safety off. Leave it on in case your feet slip.');
add('calf_sl_db', ['Stretch', 'Raise'], [{ ...heelLow, foot2: [44, 72], toe2: 30, arm: [0, 0], arm2: [60, 80] }, { ...heelHigh, foot2: [45, 64], toe2: 30, arm: [0, 0], arm2: [60, 80] }], [STEP, ['line', [82, 10], [82, 90]], DB2()], calf('Stand on one foot on the edge of a step, holding a dumbbell. Use your free hand for balance.'), 'Leaning on the wall to push yourself up.');
add('calf_bw', ['Stretch', 'Raise'], [{ ...heelLow, hand: [79.5, 34] }, { ...heelHigh, hand: [79.5, 26] }], [STEP, ['line', [82, 6], [82, 90]]], calf('Stand on the edge of a step on the balls of your feet, one hand on a wall.'), 'Rushing. Try 2 seconds up and 3 seconds down.');

add('calf_sl_bw', ['Stretch', 'Raise'], [{ ...heelLow, foot2: [44, 72], toe2: 30, hand: [79.5, 34] }, { ...heelHigh, foot2: [45, 64], toe2: 30, hand: [79.5, 26] }], [STEP, ['line', [82, 6], [82, 90]]], [
  'Stand on one foot on the edge of a step, one hand on a wall.',
  'Let your heel drop until you feel a stretch.',
  'Push up onto your toes as high as you can and pause.',
  'Lower slowly. Finish one side, then switch.'], 'Leaning on the wall to push yourself up.');

// ---------- Core ----------
add('hanging_leg_raise', ['Hang', 'Raise'], [{ hip: [56, 47], t: 0, leg: [2, -6], toe: 40, hand: [57, -2] }, { hip: [58, 46.5], t: -8, leg: [92, 84], hand: [57, -2] }], [['bar', [57, -2]]], [
  'Hang from a bar with straight arms.',
  'Tighten your stomach and keep your legs together.',
  'Raise your legs until your thighs are level with the floor, or higher.',
  'Lower slowly without swinging.'], 'Swinging. Bend your knees to make it easier.');
add('cable_crunch', ['Start', 'Crunch'], [{ hip: [46, 68], t: 14, leg: [2, -90], toe: -70, hand: [62, 37] }, { hip: [45, 68], t: 62, curl: 5, nod: -25, leg: [2, -90], toe: -70, hand: [76, 65] }], [['cable', [74, -10], 'hand']], [
  'Kneel below a high pulley and hold the rope beside your head.',
  'Keep your hips still.',
  'Curl your ribs towards your hips, bringing your elbows to your thighs.',
  'Uncurl slowly.'], 'Sitting back onto your heels. Only your stomach should move the weight.');
add('pallof', ['Start', 'Press out'], [{ ...stand, foot: [56, 87], hand: [63, 38] }, { ...stand, foot: [56, 87], hand: [79.5, 35] }], [['over', 'hand', [86, 69], 'eq-c'], ['bar', [86, 69]]], [
  'Set the cable or band at chest height and stand side-on to it.',
  'Hold the handle at your chest with both hands.',
  'Press it straight out and hold for 2 seconds. Don\'t let it turn you.',
  'Bring it back in. Do both sides.'], 'Twisting towards the cable.', 'The cable pulls from the side.');
add('plank', ['Hold'], [{ hip: [52.5, 78], t: 80, foot: [18, 84], toe: 15, arm: [0, 90] }], [], [
  'Rest on your forearms with your elbows under your shoulders.',
  'Lift your hips so your body is straight from head to heels.',
  'Tighten your stomach and glutes, and keep breathing.',
  'Hold for the time shown.'], 'Letting your hips sag or stick up.');
add('side_plank', ['Hold'], [{ ...F, elbowL: [37.5, 28], handL: [41, 18], elbow: [79, 38.5], hand: [68.5, 45], turn: [-72, 21.5] }], [], [
  'Lie on your side and rest on your forearm, elbow under your shoulder.',
  'Stack your feet, or put one in front of the other.',
  'Lift your hips until your body is straight.',
  'Hold and keep breathing. Do both sides.'], 'Letting your hips drop or roll forward.');
const table = { hip: [54, 83], t: -90, leg: [176, 92], toe: 180, leg2: [176, 92], toe2: 180, arm: [180, 180], arm2: [180, 180] };
add('dead_bug', ['Start', 'Reach'], [table, { ...table, arm: [262, 264], leg2: [98, 94] }], [], [
  'Lie on your back with your arms straight up and knees bent above your hips.',
  'Press your lower back into the floor.',
  'Slowly reach one arm back and straighten the opposite leg, close to the floor.',
  'Return and switch sides.'], 'Letting your lower back lift. Reach less far if it does.');
add('reverse_crunch', ['Start', 'Curl up'], [{ ...lie, leg: [176, 92], toe: 180, hand: [52, 87] }, { ...lie, hip: [52, 74], t: -112, curl: 4, leg: [222, 130], toe: 220, hand: [52, 87], nod: 20 }], [], [
  'Lie on your back with your knees bent above your hips, arms by your sides.',
  'Press your lower back into the floor.',
  'Curl your hips off the floor, bringing your knees towards your chest.',
  'Lower slowly.'], 'Swinging your legs. Think of rolling your hips up.');
add('crunch', ['Start', 'Curl up'], [{ hip: [56, 83], t: -90, foot: [78, 87], hand: [25, 77] }, { hip: [56, 83], t: -66, curl: 4, foot: [78, 87], hand: [30, 63], nod: -8 }], [], [
  'Lie on your back with your knees bent and feet flat.',
  'Rest your fingertips beside your head.',
  'Curl your shoulders off the floor, bringing your ribs towards your hips.',
  'Lower slowly.'], 'Pulling on your neck. Keep a gap between your chin and chest.');
add('side_bend_db', ['Start', 'Bend'], [{ ...F, elbow: [73, 40.5], hand: [75, 52], elbowL: [40, 19], handL: [50, 14] }, { ...F, t: 20, elbow: [80, 45.5], hand: [82, 57], elbowL: [55, 14], handL: [64, 10] }], [['db', 'hand', 0, 'one']], [
  'Stand tall with a dumbbell or kettlebell in one hand, the other hand behind your head.',
  'Bend sideways towards the weight, sliding it down your leg.',
  'Pull yourself back up with the opposite side of your waist.',
  'Finish one side, then switch.'], 'Holding a weight in both hands, which cancels the work out.');

add('woodchop', ['Start', 'Chop'], [{ ...F, elbow: [80, 20], hand: [74, 11], elbowL: [60, 19], handL: [71, 12] }, { ...F, t: -8, elbow: [57, 38], hand: [47, 47], elbowL: [41, 41], handL: [44, 49] }], [['cable', [106, -6], 'hand', 'one']], [
  'Set the pulley high. Stand side-on to it and hold the handle with both hands.',
  'Start with your hands above the shoulder nearest the cable.',
  'Turn your body and pull down across to the opposite hip, arms almost straight.',
  'Return slowly. Finish one side, then switch.'], 'Pulling with your arms. The turn comes from your waist.');
add('bird_dog', ['Start', 'Reach'], [{ hip: [42, 68.5], t: 76, leg: [0, -90], toe: -75, hand: [68, 87] }, { hip: [42, 68.5], t: 76, leg: [0, -90], toe: -75, leg2: [-88, -94], arm: [100, 100], hand2: [68, 87] }], [], [
  'Start on your hands and knees, hands under your shoulders and knees under your hips.',
  'Tighten your stomach and keep your back flat.',
  'Reach one arm forward and the opposite leg back until both are level. Hold for 2 seconds.',
  'Return and switch sides.'], 'Letting your hips tip or your lower back sag.');
add('hollow_hold', ['Hold'], [{ hip: [58, 83.5], t: -76, curl: 3, leg: [102, 100], arm: [254, 252], nod: -8 }], [], [
  'Lie on your back and press your lower back into the floor.',
  'Lift your shoulders and legs a little off the floor.',
  'Stretch your arms past your head and keep your legs straight.',
  'Hold for the time shown, and keep breathing.'], 'Letting your lower back lift. Bend your knees or raise your legs to make it easier.');

// ---------- Kettlebells ----------
const swung = { ...hinge, hip: [44, 57], t: 68, hand: [51, 66], arm2: [-14, -4] };
const racked = { ...stand, hand: [62.5, 32], arm2: [4, 10] };
const overhead = { ...stand, hand: [57.5, 3.6], arm2: [4, 10], bell: 45 };
add('kb_deadlift', ['Start', 'Stand up'], [{ hip: [42, 66], t: 56, foot: [55, 87], hand: [58, 77.5] }, { ...stand, hand: [60, 52] }], [['kb', 'hand']], [
  'Stand with the kettlebell between your feet, feet a little wider than your hips.',
  'Push your hips back, bend your knees and hold the handle with both hands. Back flat, chest up.',
  'Push the floor away and stand tall.',
  'Push your hips back to lower it to the same spot.'], 'Rounding your back, or squatting straight down. Your hips go back first.');
add('kb_clean', ['Start', 'Clean'], [swung, racked], [['kb', 'hand']], [
  'Hold the kettlebell in one hand and swing it back between your legs, back flat.',
  'Snap your hips forward and let it rise close to your body.',
  'Turn your hand around it so it lands softly on your forearm, fist by your collarbone and elbow tucked in.',
  'Let it drop back into the next swing. Finish one arm, then switch.'], 'Curling it up, or letting it flip over and bang your wrist. Start light.');
add('kb_press', ['Start', 'Press'], [racked, overhead], [['kb', 'hand']], [
  'Hold the kettlebell at your shoulder in one hand, resting on your forearm with your elbow tucked in.',
  'Tighten your stomach and glutes.',
  'Press up until your arm is straight, with your wrist straight too.',
  'Lower it back to your shoulder. Finish one arm, then switch.'], 'Leaning back or to the side to get it up.');
add('kb_clean_press', ['Start', 'Clean', 'Press'], [swung, racked, overhead], [['kb', 'hand']], [
  'Hold the kettlebell in one hand and swing it back between your legs, back flat.',
  'Snap your hips forward and guide it up to your shoulder, resting on your forearm.',
  'Stop for a moment, then press it up until your arm is straight.',
  'Lower it to your shoulder, then let it swing back down. Finish one arm, then switch.'], 'Rushing into the press. Stand tall and tight first.');
add('floor_press', ['Start', 'Lower'], [{ hip: [54, 83], t: -90, foot: [76, 87], hand: [31, 58.5] }, { hip: [54, 83], t: -90, foot: [76, 87], hand: [38, 70] }], [['dbe', 'hand']], [
  'Lie on your back with your knees bent and a dumbbell or kettlebell in each hand.',
  'Hold them above your chest with straight arms.',
  'Lower until the backs of your arms touch the floor.',
  'Stop for a moment, then press back up.'], 'Dropping your elbows onto the floor. Lower them gently, about 45° from your sides.');
const upHigh = { arm: [180, 180], bell: 45 };
add('turkish_getup', ['Start', 'Sit up', 'Kneel', 'Stand up'], [
  { hip: [50, 83], t: -90, foot: [70, 87], foot2: [84, 87], ...upHigh, hand2: [16, 86] },
  { hip: [50, 82], t: -45, foot: [70, 87], foot2: [84, 87], ...upHigh, hand2: [24, 87] },
  { hip: [53, 68], t: 0, foot: [70, 87], foot2: [32, 82], toe2: 35, ...upHigh, arm2: [4, 10] },
  { hip: [71, 52.3], t: 0, foot: [70, 87], foot2: [68, 86.2], ...upHigh, arm2: [4, 10] }], [['kb', 'hand']], [
  'Lie on your back with the weight held straight up in one hand, that knee bent and foot flat.',
  'Look at the weight, roll onto your other elbow and push up to sitting on that hand.',
  'Lift your hips, sweep your straight leg back under you and kneel. Then stand up.',
  'Go back down the same way, one step at a time. Finish one side, then switch.'], 'Rushing, or letting your arm bend. Learn it without a weight first.');

/** Steps and diagram for a built-in exercise, or null for custom ones. */
export const howTo = (id) => (Object.hasOwn(G, id) ? G[id] : null);

// ---------- How it moves ----------

const LIFT = 1, LOWER = 2, PAUSE = 0.4;
/** Where the first move is the slow one, and what the way back is called. */
const DOWN_FIRST = { Lower: 'Push back up', Open: 'Bring back together', Hinge: 'Stand back up', 'Step and lower': 'Push back up', 'Step back': 'Push back up', 'Slide out': 'Pull back in', Reach: 'Bring back in' };
/** The way back when it goes down. Anything else is 'Slowly back'. */
const GOES_DOWN = ['Shrug', 'Raise', 'Lift', 'Stand up', 'Step up', 'Curl', 'Curl up', 'Press'];
const LOWERED = ['pullup', 'chinup', 'assisted_pullup', 'row_bb', 'row_ub', 'row_db', 'cs_row_db', 'tbar_row', 'backpack_row', 'inverted_row'];
/** Where the words above don't fit: [there, back] in seconds, and the way back. */
const OWN = {
  rear_delt_m: [LIFT, LOWER, 'Slowly back'], nordic_curl: [LOWER, LIFT, 'Pull back up'], back_ext: [LOWER, LIFT, 'Lift back up'], leg_press: [LOWER, LIFT, 'Push away'],
  seated_leg_curl: [LIFT, LOWER, 'Slowly back'], chest_press_m: [LIFT, LOWER, 'Slowly back'], kb_swing: [0.8, 0.8, 'Let it swing back'], kb_clean: [0.8, 0.8, 'Swing back down'], band_walk: [LIFT, LIFT, 'Bring your feet in'],
};

/** With more than two pictures: every move of a rep, there and back again. */
const MANY = {
  kb_clean_press: [['Clean', 0.8], ['Press', LIFT], ['Lower to your shoulder', LOWER], ['Swing back down', 0.8]],
  turkish_getup: [['Sit up', LOWER], ['Kneel', LOWER], ['Stand up', LOWER], ['Back to kneeling', LOWER], ['Back to sitting', LOWER], ['Lie down', LOWER]],
};

/** The moves of a rep: [{label, sec}], there and back, so two for most. Null for holds. Lowering takes 2 seconds, lifting 1. */
export function movesOf(id) {
  const [, second] = howTo(id)?.frames || [];
  if (!second) return null;
  if (MANY[id]) return MANY[id].map(([label, sec]) => ({ label, sec }));
  const down = DOWN_FIRST[second[0]];
  const [there, back, word] = OWN[id] || (down ? [LOWER, LIFT, down] : [LIFT, LOWER, GOES_DOWN.includes(second[0]) || LOWERED.includes(id) ? 'Lower slowly' : 'Slowly back']);
  return [{ label: second[0], sec: there }, { label: word, sec: back }];
}

/** Where a rep is after `sec` seconds, over and over, with a short stop after each move: {k, move}. k: 0 at the first frame, 1 at the second, 1.5 halfway to a third. */
export function repAt(moves, sec) {
  let t = sec % moves.reduce((a, m) => a + m.sec + PAUSE, 0);
  let move = 0;
  while (move < moves.length - 1 && t >= moves[move].sec + PAUSE) { t -= moves[move].sec + PAUSE; move++; }
  const c = Math.min(1, t / moves[move].sec);
  const done = c * c * (3 - 2 * c);
  return { k: move < moves.length / 2 ? move + done : moves.length - move - done, move };
}

const EASY = 'You should be able to talk in full sentences.';
/** Steps for cardio activities. They have an icon instead of a diagram. */
const CARDIO = {
  walk: ['Walk tall and swing your arms.', 'Go fast enough to feel warm and breathe harder.', EASY],
  incline_walk: ['Set the treadmill to 5–12% and a comfortable speed.', 'Walk tall with your weight over your feet.', 'Let go of the rails. Lower the incline if you need to hold on.'],
  bike: ['Set the saddle so your knee is slightly bent at the bottom of the pedal stroke.', 'Keep your shoulders relaxed.', 'Pedal smoothly at about 70–90 turns a minute.'],
  rower: ['Push with your legs first.', 'Then lean back slightly and pull the handle to your lower ribs.', 'Go back in the opposite order: arms, body, legs.', 'Aim for about 20–26 strokes a minute.'],
  elliptical: ['Stand tall with your whole foot on the pedals.', 'Push and pull the handles to share the work.', 'Add resistance before you add speed.'],
  hike: ['Pick a route that fits your time, and take water.', 'Use short steps uphill.', 'Slow down on the way down to protect your knees.'],
  swim: ['Warm up with a few easy lengths.', 'Pick any stroke you can keep smooth.', 'Rest at the wall when your technique slips.'],
  stairs: ['Stand tall and put your whole foot on each step.', 'Rest your hands lightly on the rails.', 'Pick a pace you can keep up without leaning on your arms.'],
  kb_circuit: ['Pick 3 or 4 moves, such as swings, goblet squats and rows.', 'Work for 30 seconds, then rest for 30.', 'Use a weight you can control when you\'re tired.'],
  bw_circuit: ['Pick 3 or 4 moves, such as squats, push-ups and mountain climbers.', 'Work for 30 seconds, then rest for 30.', 'Slow down if your form slips.'],
  jump_rope: ['Turn the rope with your wrists, elbows close to your sides.', 'Jump just high enough to clear it.', 'Land softly on the balls of your feet.'],
  run: ['Warm up with 5 minutes of easy jogging or walking.', 'Take short, quick steps and land with your foot under you.', `On steady days, keep it easy. ${EASY}`],
};
export const cardioHowTo = (id) => (Object.hasOwn(CARDIO, id) ? CARDIO[id] : null);
