export async function resizePhoto(file) {
  if (!file || !file.size || file.size > 15 * 1024 * 1024)
    throw Error("請選擇 15 MB 以內的實物相片");
  let objectURL;
  let bitmap;
  try {
    if (typeof createImageBitmap === "function")
      bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap) {
      const img = new Image();
      objectURL = URL.createObjectURL(file);
      img.src = objectURL;
      await img.decode().catch(() => { throw Error("無法開啟相片，請選擇 JPG、PNG 或 WebP"); });
      bitmap = img;
    }
    const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const image = canvas.toDataURL("image/jpeg", quality);
      if (image.length < 690000) return image;
    }
    throw Error("相片太大，請裁切後再試");
  } finally {
    bitmap?.close?.();
    if (objectURL) URL.revokeObjectURL(objectURL);
  }
}
