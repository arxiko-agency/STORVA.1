import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NavbarComponent } from '../../components/navbar/navbar.component';
import { SidebarComponent } from '../../components/sidebar/sidebar.component';
import { ToastContainerComponent } from '../../components/toast-container/toast-container.component';

import { AppStateService } from '../../../core/services/app-state.service';
import { AuthService } from '../../../core/services/auth.service';
import { StoreService } from '../../../core/services/store.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-shell',
  standalone: true,
  imports: [RouterOutlet, NavbarComponent, SidebarComponent, ToastContainerComponent],
  templateUrl: './app-shell.component.html',
  styleUrl: './app-shell.component.css',
})
export class AppShellComponent implements OnInit {
  private readonly appState = inject(AppStateService);
  private readonly auth = inject(AuthService);
  private readonly stores = inject(StoreService);

  // Pages render only after the active store is known.
  readonly ready = signal(false);

  ngOnInit(): void {
    const role = this.auth.user()?.role;
    if (role !== 'store_owner' && role !== 'super_admin') {
      this.ready.set(true);
      return;
    }
    this.stores.getMyStores().subscribe({
      next: (list) => {
        const saved = this.appState.activeTenantSlug();
        const own = list.find((s) => s.slug === saved);
        // A super admin may have another owner's store selected: never swap it for their own.
        if (!own && saved && role === 'super_admin') {
          this.appState.setActiveTenant(saved, saved);
        } else {
          const store = own ?? list[0];
          this.appState.setActiveTenant(store?.name ?? 'Default Workspace', store?.slug ?? null);
        }
        this.ready.set(true);
      },
      error: () => this.ready.set(true),
    });
  }
}
