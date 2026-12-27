{
    const $ = id => document.getElementById(id);
    const moves = document.documentElement.classList.contains('motion');

    /** Two scores as the app draws them: where the notes are, as places in time (960 per quarter note) and pixels of the app. */
    const elise = { height: 300, points: [80.7, 107.6, 151.5, 178.5, 205.4, 232.3, 259.2, 286.1, 330.1, 353.3, 376.4, 399.6, 422.7, 445.9, 486.1, 513.3, 540.5, 567.8, 595, 622.3, 666.5, 693.5, 720.4, 747.3, 774.2, 801.1, 845.1, 872, 898.9, 925.8, 952.8, 979.7, 1023.6, 1046.8, 1070, 1093.1, 1116.3, 1139.4, 1179.6, 1206.6, 1233.5, 1260.4, 1287.3, 1314.2, 1358.2, 1381.4, 1404.5, 1427.7, 1450.8, 1474, 1514.2].map((x, i) => [i * 240, x]) };
    const april = { height: 320, points: [[0,108.6],[480,152.5],[960,178.5],[1440,204.4],[1920,230.4],[2400,256.4],[2880,282.4],[3360,326.5],[3840,356.6],[4320,386.8],[4800,416.9],[5280,447.1],[5760,477.2],[6240,534.2],[6720,567.4],[7200,600.6],[7680,633.8],[8160,667],[8640,700.2],[9120,751.5],[9600,777.5],[10080,803.4],[10560,829.4],[11040,855.4],[11520,881.4],[12000,934.2],[12480,984.8],[12960,1035.3],[13440,1085.8],[13920,1136.3],[14400,1186.8],[14880,1255.5],[15360,1281.5],[15840,1307.4],[16320,1333.4],[16800,1359.4],[17280,1385.4],[17760,1429.5],[18240,1480],[18720,1530.4],[19200,1580.9],[19680,1631.4],[20160,1681.9],[20640,1750.5],[21120,1776.5],[21600,1802.4],[22080,1828.4],[22560,1854.4],[23040,1880.4],[23520,1924.5]] };
    const STEP = 240;
    const endOf = score => score.points.at(-1)[0];
    function placeOf({ points }, tick) {
        const next = Math.max(1, points.findIndex(p => p[0] > tick));
        const [a, b] = tick >= points.at(-1)[0] ? points.slice(-2) : [points[next - 1], points[next]];
        return a[1] + ((b[1] - a[1]) * (tick - a[0])) / (b[0] - a[0]);
    }

    /** Shows the score with the marker a third across, as the app does. */
    function makeRibbon(el, score, height) {
        const strip = el.querySelector('.strip');
        let unit = 1;
        let now = 0;
        const show = tick => {
            now = tick;
            strip.style.transform = `translate3d(${el.clientWidth / 3 - placeOf(score, tick) * unit}px, 0, 0)`;
        };
        const fit = () => {
            unit = height(el.clientWidth) / score.height;
            el.style.setProperty('--u', `${unit}px`);
            show(now);
        };
        fit();
        addEventListener('resize', fit);
        return show;
    }

    // ------------------------------------------------------------ Hero

    // Five lines of a staff that swing across the page.
    $('lines').innerHTML = Array.from({ length: 5 }, (_, i) => `<path vector-effect="non-scaling-stroke" stroke-width="1.6" d="M0 ${330 + i * 26} C 300 ${120 + i * 34}, 560 ${560 + i * 16}, 860 ${330 + i * 30} S 1330 ${60 + i * 20}, 1600 ${210 + i * 36}"/>`).join('');

    const showPlaying = makeRibbon($('playing'), elise, width => width * 0.47);
    /** The sixteenth notes at which the right hand plays. */
    const melody = new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 35, 36, 37, 38, 41, 42, 43, 44]);
    let tick = 0;
    let heard = -1;
    function play(time) {
        tick += (time / 1000) * 960 * 1.05;
        // The music itself goes back to the beginning here.
        if (tick >= endOf(elise)) [tick, heard] = [0, -1];
        showPlaying(tick);
        const step = Math.floor(tick / STEP);
        if (step !== heard) {
            heard = step;
            if (melody.has(step) && step % 2 === 0) rise();
        }
    }
    function rise() {
        const note = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        note.innerHTML = `<use href="#${Math.random() < 0.5 ? 'eighth' : 'pair'}"/>`;
        note.style.cssText = `left: ${34 + Math.random() * 3}%; top: 14%; --drift: ${Math.round((0.05 + Math.random() * 0.4) * $('rising').clientWidth)}px; --turn: ${Math.round(Math.random() * 60 - 30)}deg`;
        note.addEventListener('animationend', () => note.remove());
        $('rising').append(note);
    }

    // ------------------------------------------------------- Follow me

    const showFollowing = makeRibbon($('following'), april, width => width * 0.47);
    const bars = [...$('level').children];
    /** Here the player stops for a while, in ticks and seconds. */
    const stops = [[6240, 2.2], [14880, 2.6]];
    const player = { tick: 0, speed: 1, waits: 0, stop: 0 };
    function follow(time, now) {
        const seconds = time / 1000;
        const before = player.tick;
        if (player.waits > 0) player.waits -= seconds;
        else {
            player.speed += (1 - player.speed) * Math.min(1, seconds * 3);
            player.tick += seconds * 1500 * player.speed;
            const stop = stops.find(([at]) => before < at && player.tick >= at);
            if (stop) [player.tick, player.waits, player.speed] = [stop[0], stop[1], 0.3];
            if (player.tick >= endOf(april)) player.tick = 0;
        }
        showFollowing(player.tick);
        const isPlaying = player.waits <= 0;
        bars.forEach((bar, i) => (bar.style.transform = `scaleY(${isPlaying ? 0.35 + 0.6 * Math.abs(Math.sin(now / (130 + 23 * i) + i * 1.7)) : 0.18})`));
        const text = isPlaying ? 'Listening' : 'You paused';
        if ($('heard').textContent !== text) $('heard').textContent = text;
    }

    // -------------------------------------------------------- Scrolling

    const layers = [...document.querySelectorAll('[data-depth]')].map(el => ({ el, depth: Number(el.dataset.depth), home: 0, isHero: !!el.closest('.hero') }));
    const scan = document.querySelector('.scan');
    const steps = [...scan.querySelectorAll('.steps li')];
    /** From 0 to 1 while x goes from a to b, with a soft start and end. */
    const ramp = (x, a, b) => {
        const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
    };
    function measure() {
        for (const layer of layers) {
            layer.el.style.translate = '';
            const box = layer.el.getBoundingClientRect();
            layer.home = box.top + scrollY + box.height / 2;
        }
    }
    function scroll() {
        const height = innerHeight;
        for (const { el, depth, home, isHero } of layers) {
            // In the hero, everything starts in its place. Further down, it is in its place in the middle of the screen.
            const by = isHero ? scrollY : scrollY + height / 2 - home;
            if (Math.abs(by) < height * 1.6) el.style.translate = `0 ${(by * depth).toFixed(1)}px`;
        }
        const box = scan.getBoundingClientRect();
        const p = Math.max(0, Math.min(1, -box.top / (box.height - height)));
        const read = ramp(p, 0.2, 0.68);
        const come = ramp(p, 0.12, 0.3);
        const style = scan.style;
        style.setProperty('--read', read.toFixed(4));
        style.setProperty('--lit', (ramp(p, 0.17, 0.22) * (1 - ramp(p, 0.67, 0.72))).toFixed(3));
        style.setProperty('--zoom', (1.02 - 0.02 * come - 0.05 * ramp(p, 0.7, 0.9)).toFixed(4));
        style.setProperty('--drop', (170 * (1 - come)).toFixed(2));
        style.setProperty('--tilt', (9 * (1 - come) + 2 * (1 - ramp(p, 0.7, 0.9))).toFixed(2));
        const now = p < 0.17 ? 0 : p < 0.7 ? 1 : 2;
        steps.forEach((step, i) => step.classList.toggle('now', i === now));
    }

    if (moves) {
        const seen = new Set();
        const watch = new IntersectionObserver(entries => entries.forEach(e => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))));
        for (const el of [$('playing'), $('following')]) watch.observe(el);
        let scrolled = -1;
        let last = 0;
        const frame = now => {
            requestAnimationFrame(frame);
            const time = Math.min(60, now - last);
            last = now;
            if (seen.has($('playing'))) play(time);
            if (seen.has($('following'))) follow(time, now);
            if (scrollY !== scrolled) {
                scrolled = scrollY;
                scroll();
            }
        };
        const start = () => {
            measure();
            scrolled = -1;
        };
        addEventListener('resize', start);
        addEventListener('load', start);
        start();
        requestAnimationFrame(frame);
    } else {
        showPlaying(8 * STEP);
        showFollowing(7680);
    }

    // ------------------------------------------------------ Wait for me

    const showPractice = makeRibbon($('practice'), elise, width => Math.max(210, Math.min(300, width * 0.5)));
    /** The right hand, as the step and the note. */
    const tune = [[0, 'E5'], [1, 'D♯5'], [2, 'E5'], [3, 'D♯5'], [4, 'E5'], [5, 'B4'], [6, 'D5'], [7, 'C5'], [8, 'A4']];
    const semitones = { A4: 69, 'A♯4': 70, B4: 71, C5: 72, 'C♯5': 73, D5: 74, 'D♯5': 75, E5: 76, F5: 77 };
    const whites = Object.keys(semitones).filter(name => name.length === 2);
    const nameOf = note => note.slice(0, -1);
    let next = 0;

    const keys = $('keys');
    for (const note of Object.keys(semitones)) {
        const key = document.createElement('button');
        const isWhite = whites.includes(note);
        key.type = 'button';
        key.className = isWhite ? 'white' : 'black';
        key.textContent = nameOf(note);
        key.setAttribute('aria-label', nameOf(note).replace('♯', ' sharp'));
        if (!isWhite) key.style.left = `${((whites.indexOf(note.replace('♯', '')) + 1) / whites.length) * 100}%`;
        // At once when the key goes down, as on a piano. A click without it comes from the keyboard or a screen reader.
        key.addEventListener('pointerdown', () => strike(key, note));
        key.addEventListener('click', event => event.detail === 0 && strike(key, note));
        keys.append(key);
    }

    function strike(key, note) {
        sound(semitones[note]);
        key.classList.remove('no');
        key.classList.add('down');
        setTimeout(() => key.classList.remove('down'), 160);
        if (next < tune.length && tune[next][1] === note) next++;
        else if (next < tune.length) {
            void key.offsetWidth;
            key.classList.add('no');
        }
        showNext();
    }

    function showNext() {
        const isDone = next === tune.length;
        showPractice(isDone ? 9 * STEP : tune[next][0] * STEP);
        $('status').textContent = isDone ? 'That was the last note' : 'Waiting for you';
        $('hint').textContent = isDone ? 'Well played!' : `Next note: ${nameOf(tune[next][1])}`;
    }
    $('again').addEventListener('click', () => {
        next = 0;
        showNext();
    });
    showNext();

    let audio;
    /** A short tone, a little like a piano. */
    function sound(midi) {
        audio ??= new AudioContext();
        void audio.resume();
        const start = audio.currentTime;
        const base = 440 * 2 ** ((midi - 69) / 12);
        for (let h = 1; h <= 6; h++) {
            const tone = audio.createOscillator();
            const loud = audio.createGain();
            tone.frequency.value = base * h * Math.sqrt(1 + 0.0004 * h * h);
            loud.gain.setValueAtTime(0, start);
            loud.gain.linearRampToValueAtTime(0.16 / h ** 1.5, start + 0.006);
            loud.gain.exponentialRampToValueAtTime(0.0001, start + 1.6 / Math.sqrt(h));
            tone.connect(loud).connect(audio.destination);
            tone.start(start);
            tone.stop(start + 1.7);
        }
    }
}
