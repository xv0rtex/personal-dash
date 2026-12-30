// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Proyectos.
//   GET  ?area=personal|uni &status=idea|progress|waiting|done → lista compacta
//   POST { title, area?, status?, next_step?, due_date? } → apunta uno (por defecto, idea)
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { compactProject } from '#lib/server/api-v1-projects.ts';
import { AREAS, createProject, listProjects, STATUSES } from '#lib/server/projects.ts';

export const GET = v1('projects', ({ url }) => {
	const area = url.searchParams.get('area');
	const status = url.searchParams.get('status');
	if (area && !(AREAS as readonly string[]).includes(area)) throw new ApiError(400, 'area: personal, uni o trabajo');
	if (status && !(STATUSES as readonly string[]).includes(status)) throw new ApiError(400, 'status: idea, progress, waiting o done');
	return {
		projects: listProjects()
			.filter((p) => (!area || p.area === area) && (!status || p.status === status))
			.map(compactProject)
	};
});

export const POST = v1('projects', async ({ request }) => {
	const b = await readBody(request);
	try {
		const p = createProject({
			title: b.title as string,
			area: b.area as never,
			status: (b.status as never) ?? 'idea',
			next_step: b.next_step as string | undefined,
			due_date: b.due_date as string | undefined
		});
		return { ok: true, project: compactProject(p) };
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
});
