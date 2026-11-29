import { RenderMode, ServerRoute } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  // Every route, /updates included, is prerendered to static HTML so search engines see its content.
  {
    path: '**',
    renderMode: RenderMode.Prerender
  }
];
