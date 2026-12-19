/**
 * Places the words of a cloud: the biggest in the middle, each next one in the
 * free spot nearest the middle, so the whole reads as a cloud and not a line.
 *
 * Pure arithmetic, no DOM: the caller measures text and draws the result.
 * Every length is in em of the cloud's own font size.
 */
const CloudLayout = (() => {
    const LINE_HEIGHT = 1.2;     // A word's box height, in its own font size
    const GAP_X = 0.45;          // Clear space kept between words
    const GAP_Y = 0.08;
    const STRETCH = 1.8;         // The cloud aims to be this much wider than tall
    const STEP_X = 0.4;          // How finely spots are tried
    const STEP_Y = 0.3;

    const overlaps = (a, b) => (
        a.x - GAP_X < b.x + b.w && b.x - GAP_X < a.x + a.w &&
        a.y - GAP_Y < b.y + b.h && b.y - GAP_Y < a.y + a.h
    );

    /** Centre points to try, nearest the middle first (as an ellipse). */
    function spots(half, reach) {
        const list = [];
        for (let y = 0; y <= reach; y += STEP_Y) {
            for (let x = 0; x <= half; x += STEP_X) {
                const far = (x / STRETCH) ** 2 + y ** 2;
                list.push({ x, y, far });
                if (x) list.push({ x: -x, y, far });
                if (y) list.push({ x, y: -y, far });
                if (x && y) list.push({ x: -x, y: -y, far });
            }
        }
        // Ties broken the same way every time, so a cloud never reshuffles
        return list.sort((p, q) => p.far - q.far || p.y - q.y || p.x - q.x);
    }

    /**
     * items: [{ text, size }], size being the word's font size in em.
     * measure(text): the text's width in em at font size 1.
     * maxWidth: the room there is. The cloud grows taller, never wider.
     * Returns { width, height, words }, each word being its item plus
     * { size, x, y, w, h }, with x and y from the cloud's top left corner.
     * Biggest first, which is also the order the words are placed in.
     */
    function place(items, measure, maxWidth) {
        const half = maxWidth / 2;
        const boxes = items
            .slice()
            .sort((a, b) => b.size - a.size || a.text.localeCompare(b.text))
            .map((item) => {
                const unit = Math.max(0.01, measure(item.text));
                // A word wider than the room there is gets smaller, not clipped
                const size = Math.min(item.size, maxWidth / unit);
                return { ...item, size, w: unit * size, h: LINE_HEIGHT * size, x: 0, y: 0 };
            });
        if (!boxes.length) return { width: 0, height: 0, words: [] };

        // Far enough up and down for everything, even stacked badly
        const area = boxes.reduce((sum, b) => sum + (b.w + GAP_X) * (b.h + GAP_Y), 0);
        const candidates = spots(half, Math.max(4, 1.5 * area / maxWidth));
        const placed = [];
        boxes.forEach((box) => {
            const spot = candidates.find((centre) => {
                box.x = centre.x - box.w / 2;
                box.y = centre.y - box.h / 2;
                if (box.x < -half - 1e-9 || box.x + box.w > half + 1e-9) return false;
                return !placed.some((other) => overlaps(box, other));
            });
            if (!spot) {   // No room found: below everything else
                box.x = -box.w / 2;
                box.y = Math.max(...placed.map((other) => other.y + other.h)) + GAP_Y;
            }
            placed.push(box);
        });

        const left = Math.min(...placed.map((b) => b.x));
        const top = Math.min(...placed.map((b) => b.y));
        const right = Math.max(...placed.map((b) => b.x + b.w));
        const bottom = Math.max(...placed.map((b) => b.y + b.h));
        placed.forEach((b) => { b.x -= left; b.y -= top; });
        return { width: right - left, height: bottom - top, words: placed };
    }

    return { place, LINE_HEIGHT };
})();
