/** A drawn signature. Points are parts of the box (0 to 1), so it looks the same on every screen and after turning the phone. */
export type Point = readonly [x: number, y: number];
export type Stroke = Point[];

/** The box is twice as wide as high, on the screen and in the file. */
const WIDTH = 800, HEIGHT = WIDTH / 2, PEN = 5 / WIDTH;

export const paintStroke = (context: CanvasRenderingContext2D, stroke: Stroke, width: number, height: number) => {
  const [first, ...rest] = stroke;
  if (!first) return;
  context.lineWidth = Math.max(1.5, PEN * width);
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#0F172A";
  context.beginPath();
  context.moveTo(first[0] * width, first[1] * height);
  // A single point still makes a dot, such as the one of an "i".
  for (const [x, y] of rest.length ? rest : [first]) context.lineTo(x * width, y * height);
  context.stroke();
};

/** False for an empty box and for a dot. The API checks the picture again. */
export const isSigned = (strokes: readonly Stroke[]) => {
  const points = strokes.flat();
  if (points.length < 3) return false;
  const length = strokes.reduce((sum, stroke) => sum + stroke.reduce((part, [x, y], i) => (i ? part + Math.hypot(x - stroke[i - 1]![0], (y - stroke[i - 1]![1]) / 2) : 0), 0), 0);
  const spread = (axis: 0 | 1) => points.reduce((most, point) => Math.max(most, point[axis]), 0) - points.reduce((least, point) => Math.min(least, point[axis]), 1);
  return length > 0.15 && Math.max(spread(0), spread(1) / 2) > 0.06;
};

/** The PNG that is saved. It always has the same size, whatever the screen. */
export const toPng = (strokes: readonly Stroke[]) =>
  new Promise<Blob>((resolve, reject) => {
    const canvas = document.createElement("canvas"), context = canvas.getContext("2d");
    const failed = () => reject(new Error("The signature could not be read. Clear it and sign again."));
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    if (!context) return failed();
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, WIDTH, HEIGHT);
    for (const stroke of strokes) paintStroke(context, stroke, WIDTH, HEIGHT);
    canvas.toBlob((blob) => (blob ? resolve(blob) : failed()), "image/png");
  });
