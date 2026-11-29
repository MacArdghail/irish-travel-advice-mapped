import { Component, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterOutlet, RouterLink, Router, NavigationEnd, ActivatedRoute } from '@angular/router';
import { filter } from 'rxjs/operators';
import { TranslatePipe } from './translate.pipe';
import { TranslateService } from './translate.service';
import { SeoService, SeoData } from './seo.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, TranslatePipe],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  currentLang: string = '';
  isUpdatesPage: boolean = false;

  constructor(
    private translateService: TranslateService,
    private router: Router,
    private route: ActivatedRoute,
    private seo: SeoService,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    this.currentLang = this.translateService.getCurrentLang();

    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: NavigationEnd) => {
      this.isUpdatesPage = event.urlAfterRedirects === '/updates';

      // Per-page title, description and canonical (see app.routes.ts)
      let r = this.route.snapshot;
      while (r.firstChild) r = r.firstChild;
      const seo = r.data['seo'] as SeoData | undefined;
      if (seo) this.seo.set(seo);
    });
  }

  switchLanguage(lang: string) {
    this.currentLang = lang;
    this.translateService.setLanguage(lang);
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem('preferredLanguage', lang);
    }
  }

  openDFAWebsite() {
    const url = this.currentLang === 'ga'
      ? 'https://www.ireland.ie/ga/dfa/taisteal-thar-lear/comhairle/?source=travelmap.ie'
      : 'https://www.ireland.ie/en/dfa/overseas-travel/advice/?source=travelmap.ie';
    window.open(url, '_blank');
  }
}
