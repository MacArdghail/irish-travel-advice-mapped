import { Injectable, signal } from '@angular/core';
import { feature } from 'topojson-client';
import { getCountrySlug, getMarkerColor } from './map.utils';
import { TranslateService } from './translate.service';

type LeafletModule = typeof import('leaflet');

@Injectable({
  providedIn: 'root'
})
export class MapService {
  /** Whether the country shapes have loaded, so the page can show a message while they do */
  readonly status = signal<'loading' | 'ready' | 'error'>('loading');

  private L: LeafletModule | null = null;
  private map: any = null;
  private geoJsonLayer: any = null;

  // Only one country is ever outlined. Browsers can skip a "mouseout" (fast mouse movement,
  // bringToFront redrawing the shape, taps on touch screens), so we track the outlined
  // country ourselves and clear it rather than trusting every mouseout to arrive.
  private hovered: any = null;
  private static readonly HOVER_STYLE = { weight: 1.6, color: '#16212b', fillOpacity: 1 };

  // Every drawn shape, by country slug, so the page's filters and search can reach the map
  private layersBySlug = new Map<string, any[]>();
  private activeLevel = 'all';
  private focusedSlug: string | null = null;
  private pendingFocus: string | null = null;
  // Symmetric east-west so it sits exactly inside the map's maxBounds (-180..180); otherwise every
  // fly overshoots and maxBounds pushes it back, which looks like a bounce
  private static readonly WORLD_BOUNDS: [[number, number], [number, number]] = [[-56, -180], [78, 180]];

  /** Normal look for a shape: faded if a level filter is on and this country isn't at that level */
  private baseStyleFor(layer: any) {
    const matches = this.activeLevel === 'all' || layer._tmStatus === this.activeLevel;
    return { weight: 0.6, color: '#ffffff', fillOpacity: matches ? 0.92 : 0.12 };
  }

  private registerLayer(slug: string, status: string | null, layer: any) {
    layer._tmSlug = slug;
    layer._tmStatus = status;
    const list = this.layersBySlug.get(slug) ?? [];
    list.push(layer);
    this.layersBySlug.set(slug, list);
    layer.setStyle(this.baseStyleFor(layer));
  }

  private highlight(layer: any) {
    if (this.hovered && this.hovered !== layer) {
      this.hovered.setStyle(this.baseStyleFor(this.hovered));
    }
    layer.setStyle(MapService.HOVER_STYLE);
    layer.bringToFront();
    this.hovered = layer;
  }

  private unhighlight(layer?: any) {
    const target = layer ?? this.hovered;
    if (target) target.setStyle(this.baseStyleFor(target));
    if (!layer || this.hovered === layer) this.hovered = null;
  }

  /** Fade every country that isn't at this level ('all' shows everything normally). */
  setLevelFilter(level: string) {
    this.activeLevel = level;
    this.layersBySlug.forEach(layers => layers.forEach(layer => {
      if (layer !== this.hovered) layer.setStyle(this.baseStyleFor(layer));
    }));
  }

  /** Fly to a country and outline it; pass null to go back to the whole world. */
  focusCountry(slug: string | null) {
    if (!this.map) { this.pendingFocus = slug; return; }
    if (slug === this.focusedSlug) return;

    if (!slug) {
      this.focusedSlug = null;
      this.unhighlight();
      if (!this.isShowingWorld()) this.flyToWorld();
      return;
    }

    const layers = this.layersBySlug.get(slug);
    if (!layers?.length) { this.pendingFocus = slug; return; } // shapes still loading
    this.focusedSlug = slug;
    this.pendingFocus = null;

    // A country can have several shapes (e.g. islands or territories); zoom to the biggest
    const area = (b: any) => Math.abs((b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest()));
    const main = layers.reduce((best, l) => (area(l.getBounds()) > area(best.getBounds()) ? l : best));
    this.map.flyToBounds(main.getBounds(), { ...this.flyOptions(), padding: [48, 48], maxZoom: 5 });
    this.highlight(main);
  }

  /** Clear any focused country and fly back out to the whole world. */
  showWorld() {
    this.pendingFocus = null;
    this.focusedSlug = null;
    this.map?.closePopup();
    this.unhighlight();
    if (this.map && !this.isShowingWorld()) this.flyToWorld();
  }

  private flyToWorld() {
    const t = this.worldTarget();
    this.map.flyTo(t.center, t.zoom, this.flyOptions());
  }

  /**
   * The exact view the map settles on for "whole world": Leaflet's fit for the current map size,
   * then nudged inside maxBounds the same way Leaflet nudges it. Flying straight there means no
   * overshoot-and-snap-back.
   */
  private worldTarget(): { center: any; zoom: number } {
    const fit = this.map._getBoundsCenterZoom(this.L!.latLngBounds(MapService.WORLD_BOUNDS), {});
    const maxBounds = this.map.options.maxBounds;
    const center = maxBounds ? this.map._limitCenter(fit.center, fit.zoom, maxBounds) : fit.center;
    return { center, zoom: fit.zoom };
  }

  /** True when the map is already at (or very near) the whole-world view, so there's nothing to animate */
  private isShowingWorld(): boolean {
    const target = this.worldTarget();
    const zoom = this.map.getZoom();
    if (Math.abs(zoom - target.zoom) > 0.1) return false;
    // Within a few screen pixels counts as already there
    const a = this.map.project(this.map.getCenter(), zoom);
    const b = this.map.project(target.center, zoom);
    return a.distanceTo(b) < 8;
  }

  private flyOptions() {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return { animate: !reduce, duration: 0.8 };
  }

  /** Called when shapes finish loading, so filters and searches made earlier still apply. */
  private applyPendingState() {
    this.setLevelFilter(this.activeLevel);
    if (this.pendingFocus) {
      const slug = this.pendingFocus;
      this.focusedSlug = null;
      this.focusCountry(slug);
    }
  }
  private frenchOverlays: any[] = []; // Store French territory overlays
  private currentCountries: { slug: string; status: string }[] = [];
  private retryCount: number = 0;
  private readonly MAX_RETRIES: number = 2;

  constructor(private translateService: TranslateService) {}

  async initializeLeaflet() {
    const L = await import('leaflet');
    this.L = L.default || L;
    return this.L;
  }

  createMap(container: HTMLElement) {
    if (!this.L) return null;

    // Destroy existing map instance if it exists
    if (this.map) {
      this.map.remove();
      this.map = null;
      this.geoJsonLayer = null;
      this.frenchOverlays = [];
      this.layersBySlug.clear();
      this.hovered = null;
      this.focusedSlug = null;
    }

    this.map = this.L.map(container, {
      center: [20, 0],
      zoom: 2,
      minZoom: 1,
      maxZoom: 10,
      maxBounds: [[-60, -180], [90, 180]], // Exclude Antarctica (below -60 latitude)
      maxBoundsViscosity: 1.0,
      worldCopyJump: false,
      zoomControl: false,
      zoomSnap: 0.25,
      // Scroll and trackpad zoom: Leaflet's defaults (60px of scrolling per level, 40ms wait) feel
      // sluggish. These give about 2 levels per mouse-wheel notch and 2.5 per trackpad swipe
      // (defaults: 1.25 and 1.5), tested against faster settings that overshot.
      wheelPxPerZoomLevel: 30,
      wheelDebounceTime: 25
    });

    // Show the whole inhabited world whatever the map's width
    this.map.fitBounds(MapService.WORLD_BOUNDS);

    this.L.control.zoom({ position: 'topright' }).addTo(this.map);

    // Clear any leftover outline when the pointer leaves the map or a popup closes
    this.map.on('mouseout', () => this.unhighlight());
    this.map.on('popupclose', () => this.unhighlight());

    // Set the map pane background to match the page background
    const mapPane = this.map.getPane('mapPane');
    if (mapPane) {
      mapPane.style.backgroundColor = '#f3f6f5';
    }

    // Don't add a tile layer - we'll just show countries on the background color
    // This makes the ocean match the background perfectly

    // Add custom fullscreen control - pass the map div itself for fullscreen
    this.addCustomFullscreenControl(container);

    return this.map;
  }

  private addCustomFullscreenControl(mapContainer: HTMLElement) {
    if (!this.L || !this.map) return;

    // Create custom fullscreen control
    const FullscreenControl = this.L.Control.extend({
      options: {
        position: 'topright'
      },

      onAdd: () => {
        const container = this.L!.DomUtil.create('div', 'leaflet-bar leaflet-control');
        const button = this.L!.DomUtil.create('a', 'leaflet-control-fullscreen', container);
        button.href = '#';
        button.setAttribute('role', 'button');
        button.title = 'Full screen'; button.setAttribute('aria-label', 'Full screen');
        button.innerHTML = '⛶'; // Fullscreen icon
        button.style.fontSize = '18px';
        button.style.lineHeight = '30px';
        button.style.textAlign = 'center';

        this.L!.DomEvent.on(button, 'click', (e: Event) => {
          e.preventDefault();
          e.stopPropagation();
          this.toggleFullscreen(mapContainer, button);
        });

        // Listen for fullscreen changes to update button state
        const fullscreenChangeHandler = () => {
          const doc = document as any;
          const isFullscreen = doc.fullscreenElement || doc.webkitFullscreenElement || 
                              doc.mozFullScreenElement || doc.msFullscreenElement;
          
          if (!isFullscreen && !mapContainer.classList.contains('map-fullscreen-fallback')) {
            button.innerHTML = '⛶';
            button.title = 'Full screen'; button.setAttribute('aria-label', 'Full screen');
          }
        };

        document.addEventListener('fullscreenchange', fullscreenChangeHandler);
        document.addEventListener('webkitfullscreenchange', fullscreenChangeHandler);
        document.addEventListener('mozfullscreenchange', fullscreenChangeHandler);
        document.addEventListener('MSFullscreenChange', fullscreenChangeHandler);

        return container;
      }
    });

    new FullscreenControl().addTo(this.map);
  }

  private toggleFullscreen(element: HTMLElement, button: HTMLElement) {
    const doc = document as any;
    const isCurrentlyFullscreen = doc.fullscreenElement || doc.webkitFullscreenElement || 
                                   doc.mozFullScreenElement || doc.msFullscreenElement ||
                                   element.classList.contains('map-fullscreen-fallback');

    if (!isCurrentlyFullscreen) {
      // Try native fullscreen API with vendor prefixes
      const requestFullscreen = element.requestFullscreen || 
                                 (element as any).webkitRequestFullscreen || 
                                 (element as any).mozRequestFullScreen || 
                                 (element as any).msRequestFullscreen;

      if (requestFullscreen) {
        requestFullscreen.call(element).then(() => {
          button.innerHTML = '✕'; // X icon to exit
          button.title = 'Exit full screen'; button.setAttribute('aria-label', 'Exit full screen');
          // Invalidate map size after fullscreen
          if (this.map) {
            setTimeout(() => this.map.invalidateSize(), 100);
          }
        }).catch((err: Error) => {
          console.log('Native fullscreen not supported, using fallback');
          this.enableFallbackFullscreen(element, button);
        });
      } else {
        // Fallback for browsers that don't support fullscreen API (e.g., iOS Safari)
        this.enableFallbackFullscreen(element, button);
      }
    } else {
      // Exit fullscreen
      if (element.classList.contains('map-fullscreen-fallback')) {
        this.disableFallbackFullscreen(element, button);
      } else {
        const exitFullscreen = doc.exitFullscreen || 
                               doc.webkitExitFullscreen || 
                               doc.mozCancelFullScreen || 
                               doc.msExitFullscreen;
        
        if (exitFullscreen) {
          exitFullscreen.call(doc).then(() => {
            button.innerHTML = '⛶';
            button.title = 'Full screen'; button.setAttribute('aria-label', 'Full screen');
            // Invalidate map size after exiting fullscreen
            if (this.map) {
              setTimeout(() => this.map.invalidateSize(), 100);
            }
          });
        }
      }
    }
  }

  private enableFallbackFullscreen(element: HTMLElement, button: HTMLElement) {
    element.classList.add('map-fullscreen-fallback');
    document.body.style.overflow = 'hidden';
    button.innerHTML = '✕';
    button.title = 'Exit full screen'; button.setAttribute('aria-label', 'Exit full screen');
    
    // Force map to resize to new dimensions
    if (this.map) {
      setTimeout(() => {
        this.map.invalidateSize();
      }, 100);
    }
  }

  private disableFallbackFullscreen(element: HTMLElement, button: HTMLElement) {
    element.classList.remove('map-fullscreen-fallback');
    document.body.style.overflow = '';
    button.innerHTML = '⛶';
    button.title = 'Full screen'; button.setAttribute('aria-label', 'Full screen');
    
    // Force map to resize back to normal dimensions
    if (this.map) {
      setTimeout(() => {
        this.map.invalidateSize();
      }, 100);
    }
  }

  addCountryAdvisories(countries: { slug: string; status: string }[]) {
    if (!this.map || !this.L) return;

    // Store countries for re-rendering on language change
    this.currentCountries = countries;

    // Reset retry count when explicitly called (e.g., language change)
    if (this.retryCount === 0 || this.geoJsonLayer) {
      this.retryCount = 0;
    }

    if (this.geoJsonLayer) {
      this.geoJsonLayer.remove();
    }

    // Remove all French overlays
    this.frenchOverlays.forEach(overlay => {
      if (overlay && this.map) {
        this.map.removeLayer(overlay);
      }
    });
    this.frenchOverlays = [];
    this.layersBySlug.clear();
    this.hovered = null;
    this.focusedSlug = null;

    const advisoryMap = new Map<string, { slug: string; status: string }>();
    countries.forEach(country => {
      advisoryMap.set(country.slug, country);
    });

    // Country shapes: Natural Earth 1:10m (via datasets/geo-countries), stored as TopoJSON on this
    // site. Same detail as the GeoJSON, about a sixth of the size, and no third-party request.
    fetch('/geo/countries.topo.json')
      .then(response => {
        if (!response.ok) {
          throw new Error(`Failed to fetch map shapes: ${response.status}`);
        }
        return response.json();
      })
      .then(topo => feature(topo, topo.objects.countries) as any)
      .then(data => {
        if (!this.map || !this.L) return;

        const countriesWithoutAdvisory: string[] = [];

        this.geoJsonLayer = this.L.geoJSON(data, {
          filter: (feature) => {
            // Exclude France from main layer - we'll add it separately with territories
            // Also exclude Antarctica as it has no travel advisories
            const geoCountryName = feature?.properties?.name || '';
            const slug = getCountrySlug(geoCountryName);
            return slug !== 'france' && slug !== 'antarctica';
          },
          style: (feature) => {
            const geoCountryName = feature?.properties?.name || '';
            const slug = getCountrySlug(geoCountryName);
            const advisory = advisoryMap.get(slug);

            if (!advisory) {
              countriesWithoutAdvisory.push(`${geoCountryName} (slug: ${slug})`);
            }

            // Special colors for specific countries
            let fillColor = '#d5dbd9'; // grey for no advisory
            
            if (slug === 'ireland') {
              fillColor = '#16212b'; // Ireland: home, in the site's ink colour
            } else if (advisory) {
              fillColor = getMarkerColor(advisory.status);
            }

            return {
              fillColor: fillColor,
              weight: 0.6,
              opacity: 1,
              color: '#ffffff',
              fillOpacity: 0.92
            };
          },
          onEachFeature: (feature, layer) => {
            const geoCountryName = feature?.properties?.name || '';
            const slug = getCountrySlug(geoCountryName);
            const advisory = advisoryMap.get(slug);
            const translatedCountryName = this.translateService.translate(`countries.${slug}`);
            this.registerLayer(slug, advisory?.status ?? null, layer);

            // Ireland
            if (slug === 'ireland') {
              const irelandNote = this.translateService.translate('ui.ireland-note');
              layer.bindPopup(`
                <strong>${translatedCountryName}</strong><br>
                ${irelandNote}
              `);
            } else if (advisory) {
              const adviceUrl = this.getDFAUrl(slug);
              const translatedStatus = this.translateService.translate(`levels.${advisory.status}`);
              const viewAdviceText = this.translateService.translate('ui.view-official-advice');
              layer.bindPopup(`
                <strong>${translatedCountryName}</strong><br>
                ${translatedStatus}<br>
                <a href="${adviceUrl}" target="_blank" rel="noopener noreferrer">${viewAdviceText}</a>
              `);
            } else {
              const noDataText = this.translateService.translate('ui.no-advisory-data');
              layer.bindPopup(`<strong>${translatedCountryName}</strong><br><em>${noDataText}</em>`);
            }

            layer.on('mouseover', (e: any) => {
              this.highlight(e.target);
            });

            layer.on('mouseout', (e: any) => {
              this.unhighlight(e.target);
            });
          }
        }).addTo(this.map);

        this.applyPendingState();
        this.status.set('ready');

        if (countriesWithoutAdvisory.length > 0) {
          console.log('🚨 Countries without advisory data:', countriesWithoutAdvisory);
        }

        this.addFranceAndTerritories(advisoryMap);
      })
      .catch(error => {
        console.error('Failed to load country GeoJSON data:', error);
        // Retry with backoff if under max retries
        if (this.retryCount < this.MAX_RETRIES) {
          this.retryCount++;
          const delay = this.retryCount * 1500; // Progressive delay: 1.5s, 3s
          console.log(`Retrying GeoJSON load (attempt ${this.retryCount}/${this.MAX_RETRIES}) in ${delay}ms...`);
          setTimeout(() => {
            this.addCountryAdvisories(countries);
          }, delay);
        } else {
          console.error('Max retries reached. Failed to load map data.');
          this.status.set('error');
          this.retryCount = 0; // Reset for next time
        }
      });
  }

  private addFranceAndTerritories(advisoryMap: Map<string, any>) {
    if (!this.map || !this.L) return;

    // Metropolitan France and its overseas regions (gregoiredavid/france-geojson), stored as one
    // TopoJSON file on this site, one object per territory
    const territories = ['france', 'guadeloupe', 'french-guiana', 'martinique', 'reunion', 'mayotte'];

    fetch('/geo/france.topo.json')
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(topo => {
        territories.forEach(slug => {
          if (topo.objects[slug]) {
            this.addTerritoryOverlay(slug, feature(topo, topo.objects[slug]), advisoryMap);
          }
        });
      })
      .catch(error => console.log('Could not load French territories:', error));
  }

  private addTerritoryOverlay(slug: string, data: any, advisoryMap: Map<string, any>) {
    if (!this.map || !this.L) return;

    const advisory = advisoryMap.get(slug);
    if (!advisory) {
      return;
    }

    const color = getMarkerColor(advisory.status);

    const translatedName = this.translateService.translate(`countries.${slug}`);
    const translatedStatus = this.translateService.translate(`levels.${advisory.status}`);
    const adviceUrl = this.getDFAUrl(slug);
    const viewAdviceText = this.translateService.translate('ui.view-official-advice');

    const popupContent = `
      <strong>${translatedName}</strong><br>
      ${translatedStatus}<br>
      <a href="${adviceUrl}" target="_blank" rel="noopener noreferrer">${viewAdviceText}</a>
    `;

    const layer = this.L.geoJSON(data, {
      style: {
        fillColor: color,
        weight: 0.6,
        opacity: 1,
        color: '#ffffff',
        fillOpacity: 0.92
      },
      onEachFeature: (feature, layer) => {
        this.registerLayer(slug, advisory.status, layer);
        layer.bindPopup(popupContent);
        
        layer.on('mouseover', (e: any) => {
          this.highlight(e.target);
        });

        layer.on('mouseout', (e: any) => {
          this.unhighlight(e.target);
        });
      }
    });

    layer.addTo(this.map);
    this.frenchOverlays.push(layer);
    this.applyPendingState();
  }

  private getDFAUrl(countrySlug: string): string {
    const currentLang = this.translateService.getCurrentLang();
    const langPath = currentLang === 'ga' ? 'ga/dfa/taisteal-thar-lear/comhairle' : 'en/dfa/overseas-travel/advice';
    
    // Get the full translation object
    const translation = this.translateService.translate(`countries.${countrySlug}`, true);
    let slug = countrySlug;
    
    // If translation is an object with slug property, use it
    if (typeof translation === 'object' && translation !== null && 'slug' in translation) {
      slug = translation.slug;
    }
    
    return `https://www.ireland.ie/${langPath}/${slug}/?source=travelmap.ie`;
  }

  // Method to refresh map when language changes
  refreshMapLanguage() {
    if (this.currentCountries.length > 0) {
      this.addCountryAdvisories(this.currentCountries);
    }
  }
}
