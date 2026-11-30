import { Component, ElementRef, ViewChild, PLATFORM_ID, Inject, CUSTOM_ELEMENTS_SCHEMA, ChangeDetectorRef, effect, HostListener } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '../translate.pipe';
import { TranslateService } from '../translate.service';
import { MapService } from '../map.service';
import { TravelDataService } from '../travel-data.service';
import { groupByContinent } from '../continent.utils';
import { CountryCardComponent } from '../country-card';

@Component({
  selector: 'app-home',
  imports: [CommonModule, TranslatePipe, FormsModule, CountryCardComponent],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './home.html',
  styleUrl: './home.css'
})
export class HomeComponent {
  @ViewChild('map') mapContainer!: ElementRef;

  countries: { slug: string; status: string }[] = [];
  filteredCountries: { slug: string; status: string }[] = [];
  groupedCountries: { [continent: string]: { slug: string; status: string }[] } = {};
  continents: string[] = [];
  searchQuery: string = '';
  selectedLevel: string = 'all';
  groupByContinent: boolean = false;
  lastUpdated: string = '';
  currentLang: string = '';
  private lastUpdatedDate: Date | null = null;

  private focusTimer: ReturnType<typeof setTimeout> | null = null;

  /** 'loading' | 'ready' | 'error', for the message shown over the map */
  get mapStatus() { return this.mapService.status(); }

  /** Shown once the visitor has scrolled well into the list */
  showBackToTop = false;

  @HostListener('window:scroll')
  onScroll() {
    const show = window.scrollY > window.innerHeight * 1.5;
    if (show !== this.showBackToTop) {
      this.showBackToTop = show;
      this.cdr.markForCheck();
    }
  }

  backToTop() {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }

  readonly levels = ['normal-precautions', 'high-degree-of-caution', 'avoid-non-essential-travel', 'do-not-travel'];

  constructor(
    @Inject(PLATFORM_ID) private platformId: Object,
    private mapService: MapService,
    private translateService: TranslateService,
    private travelDataService: TravelDataService,
    private cdr: ChangeDetectorRef,
    private route: ActivatedRoute
  ) {
    if (isPlatformBrowser(this.platformId)) {
      import('@vercel/analytics').then(({ inject }) => inject());
    }
    this.currentLang = this.translateService.getCurrentLang();

    // React to language changes from the App shell
    effect(() => {
      const lang = this.translateService.getCurrentLang();
      if (lang !== this.currentLang) {
        this.currentLang = lang;
        this.mapService.refreshMapLanguage();
        this.updateLastUpdatedText();
      }
    });
  }

  private mapInitialized = false;

  ngOnInit() {
    // Check if route has a filter parameter
    this.route.data.subscribe(data => {
      if (data['filter']) {
        this.selectedLevel = data['filter'];
      }
    });

    this.travelDataService.getMetadata().subscribe((metadata) => {
      this.lastUpdatedDate = new Date(metadata.lastUpdated);
      this.updateLastUpdatedText();
      this.cdr.markForCheck();
    });

    this.travelDataService.getCountries().subscribe((countries) => {
      this.countries = countries;
      this.filterCountries(); // Apply filter on initial load
      // If map is already initialized, add the advisories
      if (this.mapInitialized && this.countries.length > 0) {
        this.mapService.addCountryAdvisories(this.countries);
      }
      this.cdr.markForCheck();
    });
  }

  async ngAfterViewInit() {
    if (isPlatformBrowser(this.platformId)) {
      await this.mapService.initializeLeaflet();
      this.mapService.createMap(this.mapContainer.nativeElement);
      this.mapInitialized = true;
      this.mapService.setLevelFilter(this.selectedLevel);
      // Only add advisories if countries have already loaded
      if (this.countries.length > 0) {
        this.mapService.addCountryAdvisories(this.countries);
      }
    }
  }

  filterCountries() {
    const query = this.searchQuery.toLowerCase().trim();
    let filtered = [...this.countries];
    if (this.selectedLevel !== 'all') {
      filtered = filtered.filter(c => c.status === this.selectedLevel);
    }
    if (query) {
      filtered = filtered.filter(c => {
        const name = this.translateService.translate(`countries.${c.slug}`).toLowerCase();
        return name.includes(query);
      });
    }
    if (query) {
      // Array.sort is stable, so ties stay alphabetical
      filtered.sort((a, b) => this.searchRank(a.slug, query) - this.searchRank(b.slug, query));
    }
    this.filteredCountries = filtered;
    this.scheduleMapFocus(query);
    if (this.groupByContinent) this.updateGroupedCountries();
  }

  updateGroupedCountries() {
    this.groupedCountries = groupByContinent(this.filteredCountries);
    this.continents = Object.keys(this.groupedCountries).sort();
  }

  /** Search ranking: names that start with the query first, then names with a word that starts with it, then the rest. */
  private searchRank(slug: string, q: string): number {
    const name: string = String(this.translateService.translate(`countries.${slug}`)).toLowerCase();
    if (name.startsWith(q)) return 0;
    if (name.split(/[\s(,-]+/).some((w: string) => w.startsWith(q))) return 1;
    return 2;
  }

  /**
   * When the search narrows to one clear country, fly the map to it; clearing the search
   * flies back out. Waits a moment so the map doesn't jump on every keystroke.
   */
  private scheduleMapFocus(query: string) {
    if (!isPlatformBrowser(this.platformId)) return;
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      if (!query) { this.mapService.focusCountry(null); return; }
      const [first, second] = this.filteredCountries;
      if (!first) return;
      const name = String(this.translateService.translate(`countries.${first.slug}`)).toLowerCase();
      const onlyMatch = !second;
      const exactName = name === query || name.startsWith(query + ' ') || name.startsWith(query + ',');
      const clearLeader = this.searchRank(first.slug, query) === 0 && (!second || this.searchRank(second.slug, query) > 0);
      if (onlyMatch || exactName || (clearLeader && query.length >= 3)) {
        this.mapService.focusCountry(first.slug);
      }
    }, 350);
  }

  countFor(level: string): number {
    return this.countries.filter(c => c.status === level).length;
  }

  /** Clicking a level shows only that level; clicking it again shows everything. */
  setLevel(level: string) {
    this.selectedLevel = this.selectedLevel === level ? 'all' : level;
    // A level filter is about the whole world, so it replaces any search and zooms back out
    this.searchQuery = '';
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.filterCountries();
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.mapService.setLevelFilter(this.selectedLevel);
    this.mapService.showWorld();
  }

  toggleGrouping() {
    this.groupByContinent = !this.groupByContinent;
    if (this.groupByContinent) this.updateGroupedCountries();
  }

  private updateLastUpdatedText() {
    if (!this.lastUpdatedDate) return;
    const day = this.lastUpdatedDate.getDate();
    const year = this.lastUpdatedDate.getFullYear();
    const monthIndex = this.lastUpdatedDate.getMonth();
    if (this.currentLang === 'ga') {
      const irishMonths = ['Eanáir','Feabhra','Márta','Aibreán','Bealtaine','Meitheamh','Iúil','Lúnasa','Meán Fómhair','Deireadh Fómhair','Samhain','Nollaig'];
      this.lastUpdated = `${day} ${irishMonths[monthIndex]} ${year}`;
    } else {
      this.lastUpdated = this.lastUpdatedDate.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric' });
    }
  }
}
