import { getColor } from 'colorthief';

/* eslint-disable eqeqeq */
const DEFAULT_HEX = '#000000';

// Loads a picture for analysis. First asks for it with CORS, so the colours can be read. If the server does not
// allow that, it loads the picture normally instead, so the cover still shows. It never rejects.
function loadImage(src: string): Promise<HTMLImageElement | null> {
  const attempt = (crossOrigin: string | null) =>
    new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      if (crossOrigin) img.crossOrigin = crossOrigin;
      img.addEventListener('load', () => resolve(img));
      img.addEventListener('error', () => resolve(null));
      img.src = src;
    });
  return attempt('Anonymous').then((img) => img ?? attempt(null));
}

function getAverageRGB(imgEl: HTMLImageElement) {
  var blockSize = 5, // only visit every 5 pixels
    defaultRGB = { r: 0, g: 0, b: 0 }, // for non-supporting envs
    canvas = document.createElement('canvas'),
    context = canvas.getContext && canvas.getContext('2d'),
    data,
    width,
    height,
    i = -4,
    length,
    rgb = { r: 0, g: 0, b: 0 },
    count = 0;

  if (!context) {
    return defaultRGB;
  }

  height = canvas.height = imgEl.naturalHeight || imgEl.offsetHeight || imgEl.height;
  width = canvas.width = imgEl.naturalWidth || imgEl.offsetWidth || imgEl.width;

  context.drawImage(imgEl, 0, 0);

  try {
    data = context.getImageData(0, 0, width, height);
  } catch (e) {
    /* security error, img on diff domain: the colours cannot be read */
    return defaultRGB;
  }

  length = data.data.length;

  while ((i += blockSize * 4) < length) {
    ++count;
    rgb.r += data.data[i];
    rgb.g += data.data[i + 1];
    rgb.b += data.data[i + 2];
  }

  if (!count) return defaultRGB;

  // ~~ used to floor values
  rgb.r = ~~(rgb.r / count);
  rgb.g = ~~(rgb.g / count);
  rgb.b = ~~(rgb.b / count);
  return rgb;
}

function componentToHex(c: any) {
  var hex = c.toString(16);
  return hex.length == 1 ? '0' + hex : hex;
}

function rgbToHex(r: number, g: number, b: number) {
  return '#' + componentToHex(r) + componentToHex(g) + componentToHex(b);
}

export const getImageAnalysis = async (src: string) => {
  const img = await loadImage(src);
  if (!img) return DEFAULT_HEX;
  const response = getAverageRGB(img);
  return rgbToHex(response.r, response.g, response.b);
};

export const getImageAnalysis2 = async (src: string) => {
  const img = await loadImage(src);
  if (!img) return DEFAULT_HEX;
  try {
    const color = await getColor(img);
    return color?.hex() ?? DEFAULT_HEX;
  } catch {
    return DEFAULT_HEX;
  }
};
