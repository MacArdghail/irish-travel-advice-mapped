import { Component, ChangeDetectorRef, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateService } from '../translate.service';
import { UpdatesService, UpdateEntry } from '../updates.service';

@Component({
  selector: 'app-updates',
  imports: [CommonModule],
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  templateUrl: './updates.html',
  styleUrl: './updates.css'
})
export class UpdatesComponent {
  updates: UpdateEntry[] = [];
  currentLang: string = '';

  constructor(
    private updatesService: UpdatesService,
    private translateService: TranslateService,
    private cdr: ChangeDetectorRef
  ) {
    this.currentLang = this.translateService.getCurrentLang();
  }

  ngOnInit() {
    this.updatesService.getUpdates().subscribe({
      next: (data) => {
        this.updates = data;
        this.cdr.markForCheck();
      },
      error: () => {
        this.updates = [];
        this.cdr.markForCheck();
      }
    });
  }

  readonly levels = ['normal-precautions', 'high-degree-of-caution', 'avoid-non-essential-travel', 'do-not-travel'];

  totalChanges(): number {
    return this.updates.reduce((n, e) => n + e.changes.length, 0);
  }

  /** 'eased', 'stricter', 'added' or 'removed' */
  directionKey(change: { from: string | null; to: string | null }): string {
    if (!change.from) return 'added';
    if (!change.to) return 'removed';
    return this.levels.indexOf(change.to) < this.levels.indexOf(change.from) ? 'eased' : 'stricter';
  }

  /** Plain-English label for the direction of a change */
  direction(change: { from: string | null; to: string | null }): string {
    const labels: Record<string, string> = { eased: 'Eased', stricter: 'Stricter', added: 'New', removed: 'Removed' };
    return labels[this.directionKey(change)] ?? '';
  }

  getStatusClass(status: string | null): string {
    if (!status) return 'removed';
    return status;
  }

  formatDate(dateStr: string): string {
    const date = new Date(dateStr);
    const lang = this.translateService.getCurrentLang();
    if (lang === 'ga') {
      const irishMonths = [
        'Eanáir', 'Feabhra', 'Márta', 'Aibreán', 'Bealtaine', 'Meitheamh',
        'Iúil', 'Lúnasa', 'Meán Fómhair', 'Deireadh Fómhair', 'Samhain', 'Nollaig'
      ];
      return `${date.getUTCDate()} ${irishMonths[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
    }
    return date.toLocaleDateString('en-IE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  getCountryName(slug: string): string {
    return this.translateService.translate(`countries.${slug}`);
  }

  getStatusLabel(status: string | null): string {
    if (!status) return 'REMOVED';
    return this.translateService.translate(`levels.${status}`);
  }

  getDFAUrl(slug: string): string {
    const lang = this.translateService.getCurrentLang();
    const langPath = lang === 'ga' ? 'ga/dfa/taisteal-thar-lear/comhairle' : 'en/dfa/overseas-travel/advice';
    const translation = this.translateService.translate(`countries.${slug}`, true);
    const urlSlug = (typeof translation === 'object' && translation !== null && 'slug' in translation)
      ? (translation as any).slug
      : slug;
    return `https://www.ireland.ie/${langPath}/${urlSlug}/?source=travelmap.ie`;
  }
}
