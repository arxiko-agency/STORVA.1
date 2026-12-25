import { Injectable, signal } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class AppStateService {
  // Phones start with the menu closed so the page content is visible first.
  readonly isMobile = (): boolean =>
    typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
  readonly sidebarCollapsed = signal<boolean>(this.isMobile());
  readonly activeTenantName = signal<string>('Default Workspace');
  readonly activeTenantSlug = signal<string | null>(localStorage.getItem('storva_active_store'));

  toggleSidebar(): void {
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  closeSidebarOnMobile(): void {
    if (this.isMobile()) this.sidebarCollapsed.set(true);
  }

  setActiveTenant(name: string, slug: string | null): void {
    this.activeTenantName.set(name);
    this.activeTenantSlug.set(slug);
    if (slug) localStorage.setItem('storva_active_store', slug);
    else localStorage.removeItem('storva_active_store');
  }
}
