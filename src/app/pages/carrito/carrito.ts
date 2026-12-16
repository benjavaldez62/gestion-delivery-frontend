import { Component, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { CartService } from '../../services/cart';
import { CartItem } from '../../models/cart';
import { MenuAdditional } from '../../models/menu';
import { MenuService } from '../../services/menu';

@Component({
  selector: 'app-carrito',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './carrito.html',
  styleUrl: './carrito.css',
})
export class Carrito {
  public readonly cart = inject(CartService);
  private readonly menuService = inject(MenuService);

  readonly editingItem = signal<CartItem | null>(null);
  readonly availableAdditionals = signal<MenuAdditional[]>([]);
  readonly additionalsByCategory = signal<Record<number, MenuAdditional[]>>({});
  readonly additionalsErrorsByCategory = signal<Record<number, string>>({});
  readonly selectedAdditionalIds = signal<number[]>([]);
  readonly additionalsLoading = signal(false);
  readonly additionalsError = signal('');
  readonly selectedAdditionals = computed(() => {
    const selectedIds = this.selectedAdditionalIds();
    return this.availableAdditionals().filter((additional) => selectedIds.includes(additional.id));
  });

  private readonly requestedCategoryIds = new Set<number>();

  constructor() {
    effect(() => {
      const categoryIds = new Set(
        this.cart.items()
          .map((item) => item.categoriaId)
          .filter((categoryId): categoryId is number => categoryId !== undefined),
      );

      for (const categoryId of categoryIds) {
        if (this.requestedCategoryIds.has(categoryId)) {
          continue;
        }

        this.requestedCategoryIds.add(categoryId);
        this.cargarAdicionalesPorCategoria(categoryId);
      }
    });
  }

  puedeEditarAdicionales(item: CartItem): boolean {
    return item.categoriaId !== undefined &&
      (this.additionalsByCategory()[item.categoriaId]?.length ?? 0) > 0;
  }

  errorDeAdicionales(item: CartItem): string {
    return item.categoriaId === undefined ? '' : this.additionalsErrorsByCategory()[item.categoriaId] ?? '';
  }

  editarAdicionales(item: CartItem): void {
    if (!this.puedeEditarAdicionales(item) || item.categoriaId === undefined) {
      return;
    }

    this.editingItem.set(item);
    this.availableAdditionals.set(this.additionalsByCategory()[item.categoriaId] ?? []);
    this.selectedAdditionalIds.set(item.adicionales.map((adicional) => adicional.id));
    this.additionalsError.set('');
    this.additionalsLoading.set(false);
  }

  toggleAdicional(adicionalId: number): void {
    this.selectedAdditionalIds.update((ids) => {
      if (ids.includes(adicionalId)) {
        return ids.filter((id) => id !== adicionalId);
      }
      return ids.length < 2 ? [...ids, adicionalId] : ids;
    });
  }

  guardarAdicionales(): void {
    const item = this.editingItem();
    if (!item || this.additionalsLoading() || this.additionalsError() || this.selectedAdditionalIds().length > 2) {
      return;
    }

    this.cart.updateAdditionals(
      item.idTemporal,
      this.selectedAdditionals().map(({ id, nombre, precio }) => ({ id, nombre, precio }))
    );
    this.cancelarEdicionAdicionales();
  }

  cancelarEdicionAdicionales(): void {
    this.editingItem.set(null);
    this.availableAdditionals.set([]);
    this.selectedAdditionalIds.set([]);
    this.additionalsError.set('');
    this.additionalsLoading.set(false);
  }

  reintentarCargaAdicionales(item: CartItem | null = this.editingItem()): void {
    if (item?.categoriaId !== undefined) {
      this.cargarAdicionalesPorCategoria(item.categoriaId);
    }
  }

  private cargarAdicionalesPorCategoria(categoryId: number): void {
    this.menuService.getAdditionals(categoryId).subscribe({
      next: (additionals) => {
        const activeAdditionals = additionals.filter((adicional) => adicional.activo);
        this.additionalsByCategory.update((current) => ({
          ...current,
          [categoryId]: activeAdditionals,
        }));
        this.actualizarErrorDeAdicionales(categoryId, '');
        if (this.editingItem()?.categoriaId === categoryId) {
          this.availableAdditionals.set(activeAdditionals);
          this.additionalsError.set('');
        }
      },
      error: (error: unknown) => {
        console.error(`Error al cargar adicionales de la categoría ${categoryId}:`, error);
        const message = 'No se pudieron cargar los adicionales. Intenta nuevamente.';
        this.actualizarErrorDeAdicionales(categoryId, message);
        if (this.editingItem()?.categoriaId === categoryId) {
          this.additionalsError.set(message);
        }
      },
    });
  }

  private actualizarErrorDeAdicionales(categoryId: number, message: string): void {
    this.additionalsErrorsByCategory.update((current) => {
      const updated = { ...current };
      if (message) {
        updated[categoryId] = message;
      } else {
        delete updated[categoryId];
      }
      return updated;
    });
  }

  increment(idTemporal: string): void {
    this.cart.updateQuantity(idTemporal, 1);
  }

  decrement(idTemporal: string): void {
    this.cart.updateQuantity(idTemporal, -1);
  }

  remove(idTemporal: string): void {
    this.cart.removeItem(idTemporal);
  }

  clear(): void {
    this.cart.clear();
  }
}
