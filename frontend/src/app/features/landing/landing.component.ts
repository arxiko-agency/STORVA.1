import {
  AfterViewInit, ChangeDetectionStrategy, Component, DestroyRef, ElementRef,
  ViewEncapsulation, computed, inject, signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './landing.component.html',
  host: { '(window:scroll)': 'onScroll()' },
})
export class LandingComponent implements AfterViewInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly menuOpen = signal(false);
  readonly scrolled = signal(false);
  readonly storeName = signal('');
  readonly storeTitle = computed(() => this.storeName().trim() || 'Verdant Living');
  readonly previewSlug = computed(
    () =>
      this.storeTitle().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') ||
      'verdant-living',
  );

  onScroll(): void {
    this.scrolled.set(window.scrollY > 10);
  }

  onNameInput(event: Event): void {
    this.storeName.set((event.target as HTMLInputElement).value);
  }

  claim(event: Event): void {
    event.preventDefault();
    const name = this.storeName().trim();
    if (name) {
      try {
        sessionStorage.setItem('storva-draft-store-name', name);
      } catch {
        /* storage may be blocked */
      }
    }
    void this.router.navigateByUrl(this.auth.isAuthenticated() ? '/dashboard' : '/login');
  }

  /** Fades sections in the first time they scroll into view. */
  ngAfterViewInit(): void {
    const items = this.host.nativeElement.querySelectorAll<HTMLElement>('.reveal');
    const show = (el: Element) => el.setAttribute('data-shown', 'true');
    if (typeof IntersectionObserver === 'undefined') {
      items.forEach(show);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            show(entry.target);
            observer.unobserve(entry.target);
          }
        }),
      { rootMargin: '140px 0px', threshold: 0.01 },
    );
    items.forEach((el) => observer.observe(el));
    this.destroyRef.onDestroy(() => observer.disconnect());
  }
}
