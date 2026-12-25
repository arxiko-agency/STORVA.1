import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface DemoItem {
  id: number;
  name: string;
  category: string;
  price: number;
}

/** UI demo only: state lives in this component and is never sent or stored. */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-qr-menu-demo',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './qr-menu-demo.component.html',
  styleUrl: './qr-menu-demo.component.css',
})
export class QrMenuDemoComponent {
  readonly restaurant = signal('');
  readonly items = signal<DemoItem[]>([]);
  readonly error = signal('');
  private nextId = 1;

  readonly groups = computed(() => {
    const map = new Map<string, DemoItem[]>();
    for (const item of this.items()) {
      map.set(item.category, [...(map.get(item.category) ?? []), item]);
    }
    return [...map];
  });

  add(name: HTMLInputElement, category: HTMLInputElement, price: HTMLInputElement): void {
    const value = Number(price.value);
    if (!name.value.trim() || !Number.isFinite(value) || value <= 0) {
      this.error.set('Enter a dish name and a price above 0.');
      return;
    }
    this.error.set('');
    this.items.update((list) => [
      ...list,
      { id: this.nextId++, name: name.value.trim(), category: category.value.trim() || 'Menu', price: value },
    ]);
    name.value = '';
    price.value = '';
    name.focus();
  }

  remove(id: number): void {
    this.items.update((list) => list.filter((item) => item.id !== id));
  }
}
