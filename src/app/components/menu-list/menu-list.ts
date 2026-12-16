import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, ParamMap } from '@angular/router';
import { Subscription } from 'rxjs';
import { CartService } from '../../services/cart';
import { Categoria, CategoriasService } from '../../services/categorias';
import { MenuService } from '../../services/menu';
import { MenuAdditional, MenuProduct } from '../../models/menu';
import { ProductCardComponent } from '../product-card/product-card';
import { ignorar404Vacio } from '../../utils/http-404';

@Component({
  imports: [ProductCardComponent],
  selector: 'app-menu-list',
  standalone: true,
  styleUrl: './menu-list.css',
  templateUrl: './menu-list.html',
})
export class MenuListComponent implements OnInit, OnDestroy {
  private readonly menuService = inject(MenuService);
  private readonly categoriasService = inject(CategoriasService);
  private readonly cartService = inject(CartService);
  private readonly route = inject(ActivatedRoute);
  private additionalsRequestId = 0;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;
  private routeSubscription: Subscription | null = null;
  private requestedCategoryId: number | null = null;

  readonly products = signal<MenuProduct[]>([]);
  readonly categories = signal<Categoria[]>([]);
  readonly searchTerm = signal('');
  readonly selectedCategoryId = signal<number | null>(null);
  readonly allProductsSelected = signal(false);
  readonly hasProductSelection = computed(
    () =>
      this.selectedCategoryId() !== null ||
      this.allProductsSelected() ||
      this.searchTerm().trim().length > 0,
  );
  readonly categoriesLoading = signal(true);
  readonly categoriesError = signal('');
  readonly filteredProducts = computed(() => {
    const searchTerm = this.normalizarTexto(this.searchTerm());
    if (searchTerm) {
      return this.products().filter(
        (product) =>
          product.activo &&
          this.normalizarTexto(product.nombre).includes(searchTerm),
      );
    }

    const categoryId = this.selectedCategoryId();
    if (categoryId !== null) {
      return this.products().filter((product) => product.categoria?.id === categoryId);
    }
    return this.allProductsSelected() ? this.products() : [];
  });
  readonly loading = signal(true);
  readonly error = signal('');
  readonly expandedProductId = signal<number | null>(null);
  readonly additionals = signal<MenuAdditional[]>([]);
  readonly additionalsByCategory = signal<Record<number, MenuAdditional[]>>({});
  readonly additionalsErrorsByCategory = signal<Record<number, string>>({});
  readonly additionalsLoading = signal(false);
  readonly additionalsError = signal('');
  readonly selectedAdditionalIds = signal<number[]>([]);
  readonly selectedAdditionalsPrice = computed(() => {
    const selectedIds = this.selectedAdditionalIds();
    return this.additionals()
      .filter((additional) => selectedIds.includes(additional.id))
      .reduce((sum, additional) => sum + additional.precio, 0);
  });
  readonly quantities = signal<Record<number, number>>({});
  readonly successMessage = signal('');

  ngOnInit(): void {
    this.routeSubscription = this.route.queryParamMap.subscribe((params) => {
      this.requestedCategoryId = this.parseCategoryId(params);
      if (this.requestedCategoryId === null) {
        this.selectedCategoryId.set(null);
        this.allProductsSelected.set(false);
        this.resetAdditionals();
        return;
      }
      this.applyRequestedCategory();
    });
    this.cargarCategorias();
    this.menuService.getProducts().subscribe({
      next: (products) => {
        this.products.set(products);
        this.cargarAdicionalesPorCategoria(products);
        this.loading.set(false);
      },
      error: (error: unknown) => {
        console.error('Error al obtener el menú:', error);
        this.error.set(
          error instanceof HttpErrorResponse && error.status === 0
            ? 'No se pudo conectar con el backend. Inicia el servidor de la API e intenta nuevamente.'
            : 'No se pudo cargar el menú. Intenta nuevamente más tarde.'
        );
        this.loading.set(false);
      },
    });
  }

  ngOnDestroy(): void {
    this.routeSubscription?.unsubscribe();
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
  }

  seleccionarCategoria(categoryId: number): void {
    this.searchTerm.set('');
    this.selectedCategoryId.set(categoryId);
    this.allProductsSelected.set(false);
    this.resetAdditionals();
  }

  mostrarTodosLosProductos(): void {
    this.searchTerm.set('');
    this.selectedCategoryId.set(null);
    this.allProductsSelected.set(true);
    this.resetAdditionals();
  }

  buscarProductos(term: string): void {
    this.searchTerm.set(term);
    this.selectedCategoryId.set(null);
    this.allProductsSelected.set(false);
    this.resetAdditionals();
  }

  buscarDesdeEvento(event: Event): void {
    const input = event.target;
    if (input instanceof HTMLInputElement) {
      this.buscarProductos(input.value);
    }
  }

  toggleAdditionals(product: MenuProduct, expanded: boolean): void {
    if (!expanded) {
      if (this.expandedProductId() === product.id) {
        this.resetAdditionals();
      }
      return;
    }

    const categoryId = product.categoria?.id;
    if (!product.activo || categoryId === undefined) {
      return;
    }

    this.expandedProductId.set(product.id);
    this.selectedAdditionalIds.set([]);
    this.additionals.set(this.additionalsByCategory()[categoryId] ?? []);
    this.additionalsError.set('');
    if (this.additionalsByCategory()[categoryId] === undefined) {
      this.cargarAdicionales(categoryId);
    }
  }

  quantityFor(productId: number): number {
    return this.quantities()[productId] ?? 1;
  }

  permiteAdicionales(product: MenuProduct): boolean {
    const categoryId = product.categoria?.id;
    return categoryId !== undefined && (this.additionalsByCategory()[categoryId]?.length ?? 0) > 0;
  }

  errorDeAdicionales(product: MenuProduct): string {
    const categoryId = product.categoria?.id;
    return categoryId === undefined ? '' : this.additionalsErrorsByCategory()[categoryId] ?? '';
  }

  changeQuantity(productId: number, delta: number): void {
    this.quantities.update((quantities) => ({
      ...quantities,
      [productId]: Math.max(1, this.quantityFor(productId) + delta),
    }));
  }

  solicitarAgregar(product: MenuProduct, quantity: number): void {
    if (!product.activo || (this.expandedProductId() === product.id && this.additionalsLoading())) {
      return;
    }

    const additionals = this.expandedProductId() === product.id
      ? this.additionals().filter((additional) => this.selectedAdditionalIds().includes(additional.id))
      : [];
    this.cartService.addItem({
      productoId: product.id,
      nombre: product.nombre,
      precioUnitario: product.precio,
      cantidad: quantity,
      categoriaId: product.categoria?.id,
      categoriaNombre: product.categoria?.nombre,
      imagenUrl: product.imagen ?? undefined,
      adicionales: additionals.map(({ id, nombre, precio }) => ({ id, nombre, precio })),
    });

    this.showSuccessMessage(
      quantity > 1
        ? `${quantity} ${product.nombre} agregados correctamente`
        : `${product.nombre} agregado correctamente`
    );
    this.quantities.update((quantities) => ({ ...quantities, [product.id]: 1 }));
    if (this.expandedProductId() === product.id) {
      this.resetAdditionals();
    }
  }

  reintentarAdicionales(product: MenuProduct): void {
    const categoryId = product.categoria?.id;
    if (categoryId !== undefined) {
      this.expandedProductId.set(product.id);
      this.cargarAdicionales(categoryId);
    }
  }

  toggleAdicional(additionalId: number): void {
    this.selectedAdditionalIds.update((selectedIds) => {
      if (selectedIds.includes(additionalId)) {
        return selectedIds.filter((id) => id !== additionalId);
      }
      if (selectedIds.length >= 2) {
        return selectedIds;
      }
      return [...selectedIds, additionalId];
    });
  }

  private cargarAdicionales(categoryId: number): void {
    const requestId = ++this.additionalsRequestId;
    this.additionalsLoading.set(true);
    this.additionalsError.set('');
    this.actualizarErrorDeAdicionales(categoryId, '');
    this.menuService.getAdditionals(categoryId).subscribe({
      next: (additionals) => {
        if (requestId !== this.additionalsRequestId) return;
        const activeAdditionals = additionals.filter((additional) => additional.activo);
        this.additionalsByCategory.update((current) => ({
          ...current,
          [categoryId]: activeAdditionals,
        }));
        this.additionalsLoading.set(false);
        this.additionals.set(activeAdditionals);
      },
      error: (error: unknown) => {
        if (requestId !== this.additionalsRequestId) return;
        console.error('Error al obtener adicionales del menú:', error);
        this.additionalsLoading.set(false);
        this.additionals.set([]);
        const message = 'No se pudieron cargar los adicionales. Puedes agregar el producto sin adicionales o reintentar.';
        this.additionalsError.set(message);
        this.actualizarErrorDeAdicionales(categoryId, message);
      },
    });
  }

  private cargarAdicionalesPorCategoria(products: MenuProduct[]): void {
    const categoryIds = new Set(
      products
        .map((product) => product.categoria?.id)
        .filter((categoryId): categoryId is number => categoryId !== undefined),
    );

    for (const categoryId of categoryIds) {
      if (this.additionalsByCategory()[categoryId] !== undefined) {
        continue;
      }

      this.menuService.getAdditionals(categoryId).subscribe({
        next: (additionals) => {
          this.additionalsByCategory.update((current) => ({
            ...current,
            [categoryId]: additionals.filter((additional) => additional.activo),
          }));
        },
        error: (error: unknown) => {
          console.error(`Error al obtener adicionales de la categoría ${categoryId}:`, error);
          this.actualizarErrorDeAdicionales(
            categoryId,
            'No se pudieron cargar los adicionales. Intenta nuevamente.',
          );
        },
      });
    }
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

  private cargarCategorias(): void {
    this.categoriasService.obtenerCategorias()
      .pipe(ignorar404Vacio({ message: '', categorias: [] as Categoria[] }))
      .subscribe({
      next: (respuesta) => {
        this.categories.set(
          (respuesta?.categorias ?? []).filter((category) => category.activo)
        );
        this.categoriesLoading.set(false);
        this.applyRequestedCategory();
      },
      error: (error: unknown) => {
        console.error('Error al obtener categorías del menú:', error);
        this.categoriesError.set('No se pudieron cargar las categorías. Intenta nuevamente más tarde.');
        this.categoriesLoading.set(false);
      },
    });
  }

  private parseCategoryId(params: ParamMap): number | null {
    const value = params.get('categoriaId');
    if (value === null || !/^[1-9]\d*$/.test(value)) return null;
    const categoryId = Number(value);
    return Number.isSafeInteger(categoryId) ? categoryId : null;
  }

  private normalizarTexto(value: string): string {
    return value
      .trim()
      .toLocaleLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  private applyRequestedCategory(): void {
    const categoryId = this.requestedCategoryId;
    if (categoryId === null || this.categoriesLoading()) return;
    if (this.categories().some((category) => category.id === categoryId)) {
      this.seleccionarCategoria(categoryId);
    }
  }

  private resetAdditionals(): void {
    this.additionalsRequestId++;
    this.expandedProductId.set(null);
    this.selectedAdditionalIds.set([]);
    this.additionals.set([]);
    this.additionalsLoading.set(false);
    this.additionalsError.set('');
  }

  private showSuccessMessage(message: string): void {
    this.successMessage.set(message);
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = setTimeout(() => {
      this.successMessage.set('');
      this.toastTimeout = null;
    }, 3500);
  }
}
