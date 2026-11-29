import { Routes } from '@angular/router';
import { HomeComponent } from './home/home';
import { UpdatesComponent } from './updates/updates';
import { SeoData } from './seo.service';

// Each route gets its own title, description and canonical URL (applied in app.ts),
// so search engines treat the pages as distinct instead of as copies of the home page.
export const routes: Routes = [
  {
    path: '', component: HomeComponent,
    data: { seo: {
      path: '/',
      title: 'Ireland Travel Advice Map | DFA Do Not Travel List & Warnings',
      description: 'Interactive map of Irish DFA travel advisories. See do not travel countries, high caution warnings & safe destinations. Updated daily from Department of Foreign Affairs.',
    } satisfies SeoData },
  },
  {
    path: 'updates', component: UpdatesComponent,
    data: { seo: {
      path: '/updates',
      title: 'Latest Changes to Irish Travel Advice | Travelmap.ie',
      description: 'Every recent change to the DFA\'s travel advice for Irish citizens: which countries moved between warning levels, and when. Checked daily.',
    } satisfies SeoData },
  },
  {
    path: 'do-not-travel', component: HomeComponent,
    data: { filter: 'do-not-travel', seo: {
      path: '/do-not-travel',
      title: 'Ireland Do Not Travel List: Countries to Avoid | Travelmap.ie',
      description: 'Every country where the DFA advises Irish citizens not to travel, on one map and list. Updated daily from the Department of Foreign Affairs.',
    } satisfies SeoData },
  },
  {
    path: 'avoid-non-essential-travel', component: HomeComponent,
    data: { filter: 'avoid-non-essential-travel', seo: {
      path: '/avoid-non-essential-travel',
      title: 'Avoid Non-Essential Travel: DFA Advice for Irish Citizens | Travelmap.ie',
      description: 'Countries where the DFA advises Irish citizens to avoid non-essential travel, on one map and list. Updated daily from the Department of Foreign Affairs.',
    } satisfies SeoData },
  },
  {
    path: 'high-degree-of-caution', component: HomeComponent,
    data: { filter: 'high-degree-of-caution', seo: {
      path: '/high-degree-of-caution',
      title: 'High Degree of Caution Countries: DFA Advice | Travelmap.ie',
      description: 'Countries where the DFA advises Irish citizens to exercise a high degree of caution, on one map and list. Updated daily from the Department of Foreign Affairs.',
    } satisfies SeoData },
  },
  {
    path: 'normal-precautions', component: HomeComponent,
    data: { filter: 'normal-precautions', seo: {
      path: '/normal-precautions',
      title: 'Normal Precautions Countries: DFA Advice | Travelmap.ie',
      description: 'Countries where the DFA advises Irish citizens to take normal precautions, on one map and list. Updated daily from the Department of Foreign Affairs.',
    } satisfies SeoData },
  },
];
