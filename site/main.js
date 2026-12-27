{
    const $ = id => document.getElementById(id);
    const moves = document.documentElement.classList.contains('motion');

    /** Two scores as the app draws them: how wide they are, and where the music is in the picture after each step in time. A quarter note has 960. */
    const elise = { width: 1675.2, step: 240, places: [80.7, 107.6, 151.5, 178.5, 205.4, 232.3, 259.2, 286.1, 330.1, 353.3, 376.4, 399.6, 422.7, 445.9, 486.1, 513.3, 540.5, 567.8, 595, 622.3, 666.5, 693.5, 720.4, 747.3, 774.2, 801.1, 845.1, 872, 898.9, 925.8, 952.8, 979.7, 1023.6, 1046.8, 1070, 1093.1, 1116.3, 1139.4, 1179.6, 1206.6, 1233.5, 1260.4, 1287.3, 1314.2, 1358.2, 1381.4, 1404.5, 1427.7, 1450.8, 1474, 1514.2] };
    const april = { width: 2105, step: 480, places: [108.6, 152.5, 178.5, 204.4, 230.4, 256.4, 282.4, 326.5, 356.6, 386.8, 416.9, 447.1, 477.2, 534.2, 567.4, 600.6, 633.8, 667, 700.2, 751.5, 777.5, 803.4, 829.4, 855.4, 881.4, 934.2, 984.8, 1035.3, 1085.8, 1136.3, 1186.8, 1255.5, 1281.5, 1307.4, 1333.4, 1359.4, 1385.4, 1429.5, 1480, 1530.4, 1580.9, 1631.4, 1681.9, 1750.5, 1776.5, 1802.4, 1828.4, 1854.4, 1880.4, 1924.5] };
    const endOf = ({ step, places }) => step * (places.length - 1);
    /** Moves a score so that this place is at the marker. */
    function show(id, { width, step, places }, tick) {
        const i = Math.floor(tick / step);
        const x = places[i] + (places[i + 1] - places[i]) * (tick / step - i);
        $(id).querySelector('.strip').style.transform = `translate3d(${(-100 * x) / width}%, 0, 0)`;
    }

    // ------------------------------------------------------------ Hero

    // Five lines of a staff that swing across the page.
    $('lines').innerHTML = Array.from({ length: 5 }, (_, i) => `<path vector-effect="non-scaling-stroke" stroke-width="1.6" d="M0 ${330 + i * 26} C 300 ${120 + i * 34}, 560 ${560 + i * 16}, 860 ${330 + i * 30} S 1330 ${60 + i * 20}, 1600 ${210 + i * 36}"/>`).join('');

    /** The sixteenth notes that send a note up: every second one, if the right hand plays there. */
    const melody = new Set([0, 2, 4, 6, 8, 12, 14, 18, 20, 24, 26, 28, 30, 32, 36, 38, 42, 44]);
    let tick = 0;
    let heard = -1;
    function play(time) {
        tick += (time / 1000) * 960 * 1.05;
        // The music itself goes back to the beginning here.
        if (tick >= endOf(elise)) tick = 0;
        show('playing', elise, tick);
        const step = Math.floor(tick / elise.step);
        if (step !== heard) {
            heard = step;
            if (melody.has(step)) rise();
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

    const bars = [...$('level').children];
    /** Here the player stops for a while, in ticks and seconds. */
    const stops = [[6240, 2.2], [14880, 2.6]];
    const player = { tick: 0, speed: 1, waits: 0 };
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
        show('following', april, player.tick);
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
        let isPaused = false;
        const buttons = document.querySelectorAll('.pause');
        for (const button of buttons) {
            button.addEventListener('click', () => {
                isPaused = !isPaused;
                for (const b of buttons) b.textContent = isPaused ? 'Go on moving' : 'Pause movement';
            });
        }
        const seen = new Set();
        const watch = new IntersectionObserver(entries => entries.forEach(e => (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target))));
        for (const el of [$('playing'), $('following')]) watch.observe(el);
        let scrolled = -1;
        let last = 0;
        const frame = now => {
            requestAnimationFrame(frame);
            const time = Math.min(60, now - last);
            last = now;
            if (!isPaused && seen.has($('playing'))) play(time);
            if (!isPaused && seen.has($('following'))) follow(time, now);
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
        show('playing', elise, 8 * elise.step);
        show('following', april, 7680);
    }

    // ------------------------------------------------------ Wait for me

    /** The right hand, with one note for each sixteenth. */
    const tune = ['E5', 'D♯5', 'E5', 'D♯5', 'E5', 'B4', 'D5', 'C5', 'A4'];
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
        key.addEventListener('click', event => {
            if (event.detail === 0) strike(key, note);
            // iPhones allow sound only from here on.
            else void audio?.resume();
        });
        keys.append(key);
    }

    function strike(key, note) {
        sound(semitones[note]);
        key.classList.remove('no');
        key.classList.add('down');
        setTimeout(() => key.classList.remove('down'), 160);
        const isRight = tune[next] === note;
        if (isRight) next++;
        else if (next < tune.length) {
            void key.offsetWidth;
            key.classList.add('no');
        }
        showNext(isRight || next === tune.length ? '' : `That was ${nameOf(note)}. `);
    }

    /** "answer" is what to say about the last key. */
    function showNext(answer = '') {
        const isDone = next === tune.length;
        show('practice', elise, next * elise.step);
        $('status').textContent = isDone ? 'That was the last note' : 'Waiting for you';
        $('hint').textContent = isDone ? 'Well played!' : `${answer}Next note: ${nameOf(tune[next])}`;
    }
    $('again').addEventListener('click', () => {
        next = 0;
        showNext();
    });
    showNext();
    document.documentElement.classList.add('ready');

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
