type Design = "sun" | "lemon";

async function artwork(design: Design) {
  const image = new Image();
  image.src = `/studio/${design}.svg`;
  await image.decode();
  return image;
}

/** Rasterise the original artwork locally so the normal PNG importers handle it. */
async function sampleFile(kind: Design | "sheet") {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = kind === "sheet" ? 1600 : 1200;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas available");
  if (kind === "sheet") {
    const images = await Promise.all([artwork("sun"), artwork("lemon")]);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    // The first sun spans x = 50…350 at y = 200 in its 400 px square.
    for (let i = 0; i < 12; i++) {
      context.drawImage(images[i % 2], (i % 3) * 400, Math.floor(i / 3) * 400, 400, 400);
    }
  } else {
    context.drawImage(await artwork(kind), 0, 0, 1200, 1200);
  }
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(new File([blob], `Sample-${kind}.png`, { type: "image/png" }));
      else reject(new Error("Could not create sample"));
    }, "image/png");
  });
}

export function StickerSamples({ sheet = false, sheetLabel = "Try sample sheet", onTry }: {
  sheet?: boolean;
  sheetLabel?: string;
  onTry: (sample: Promise<File>) => void;
}) {
  if (sheet) {
    return (
      <button className="row" style={{ width: "100%" }} onClick={() => onTry(sampleFile("sheet"))}>
        <img src="/studio/sun.svg" width="42" height="42" alt="" />
        {sheetLabel}
      </button>
    );
  }
  return (
    <div className="row">
      {(["lemon", "sun"] as const).map((design) => (
        <button className="grow" key={design} onClick={() => onTry(sampleFile(design))}>
          <img src={`/studio/${design}.svg`} width="56" height="56" alt=""
            style={{ display: "block", margin: "auto" }} />
          Try {design}
        </button>
      ))}
    </div>
  );
}
