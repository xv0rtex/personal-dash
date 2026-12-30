// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reduce una foto en el propio navegador antes de subirla: como mucho 1.600 px y en JPEG. De paso
// se quedan fuera los datos ocultos de la foto (dónde y con qué se hizo).
const SIDE = 1600;

export async function shrink(file: Blob, side = SIDE): Promise<Blob> {
	let bmp: ImageBitmap;
	try {
		bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		throw new Error('No he podido abrir esa foto');
	}
	const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bmp.width * k);
	canvas.height = Math.round(bmp.height * k);
	canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
	bmp.close();
	return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No he podido preparar la foto'))), 'image/jpeg', 0.84));
}

export async function uploadPhoto<T>(path: string, file: Blob, side?: number): Promise<T> {
	const body = await shrink(file, side);
	const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body });
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new Error((data as { message?: string } | null)?.message ?? `Error ${res.status}`);
	return data as T;
}
