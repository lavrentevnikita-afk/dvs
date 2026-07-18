import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { DataSource, In, IsNull, Repository } from 'typeorm'
import { extname, join } from 'path'
import * as fs from 'fs'
import { Category } from './category.entity'
import { Product } from './product.entity'
import { ProductImage } from './product-image.entity'
import {
  GetProductsQueryDto,
  SearchQueryDto,
  SuggestQueryDto,
  CreateCategoryDto,
  UpdateCategoryDto,
  CreateProductDto,
  UpdateProductDto,
  AdminProductsQueryDto,
  UpdateImageDto,
} from './dto'
import { Stock } from '../b2b/stock.entity'
import { Warehouse } from '../ops/warehouse.entity'
import { ArticleSequence } from './article-sequence.entity'
import { BomItem } from './bom-item.entity'
import { WAREHOUSE_CODES } from '../shared/enums'
// NOTE: images can be stored either in Object Storage (default) or locally via ENABLE_LOCAL_UPLOADS=true
import { ObjectStorageService } from '../storage/object-storage.service'
import { AuditLog } from '../admin-settings/audit-log.entity'
import { User } from '../users/user.entity'
import { City } from './city.entity'
import { StoreProfile } from '../b2b/store-profile.entity'
import { PricingService } from '../shared/pricing/pricing.service'
import { resolveUploadsRootDir } from '../shared/config/uploads-path'

@Injectable()
export class CatalogService implements OnModuleInit {
    /**
     * Ğ­ĞºÑĞ¿Ğ¾Ñ€Ñ‚ Ñ‚Ğ¾Ğ²Ğ°Ñ€Ğ¾Ğ² Ğ² CSV Ğ´Ğ»Ñ 1Ğ¡ (Windows-1251)
     */
    async exportProductsCsv(query: AdminProductsQueryDto): Promise<Buffer> {
      const { products } = await this.adminListProducts(query)
      // Ğ¤Ğ¾Ñ€Ğ¼Ğ¸Ñ€ÑƒĞµĞ¼ Ğ·Ğ°Ğ³Ğ¾Ğ»Ğ¾Ğ²ĞºĞ¸ CSV
      const headers = ['ID', 'ĞÑ€Ñ‚Ğ¸ĞºÑƒĞ»', 'ĞĞ°Ğ·Ğ²Ğ°Ğ½Ğ¸Ğµ', 'ĞšĞ°Ñ‚ĞµĞ³Ğ¾Ñ€Ğ¸Ñ', 'Ğ¦ĞµĞ½Ğ°', 'Ğ”Ğ¾ÑÑ‚ÑƒĞ¿Ğ½Ğ¾ÑÑ‚ÑŒ', 'ĞšĞ¾Ğ»Ğ¸Ñ‡ĞµÑÑ‚Ğ²Ğ¾']
      const rows = [headers]
      for (const p of products) {
        rows.push([
          p.id,
          p.article ?? '',
          p.name ?? '',
          p.category?.name ?? '',
          p.price ?? '',
          p.isAvailable ? 'Ğ’ Ğ½Ğ°Ğ»Ğ¸Ñ‡Ğ¸Ğ¸' : 'ĞĞµÑ‚',
          p.stockQty ?? '',
        ].map((v) => String(v).replace(/"/g, '""')))
      }
      // Ğ¡Ğ¾Ğ±Ğ¸Ñ€Ğ°ĞµĞ¼ CSV
      const csvString = rows.map(r => r.map(v => `"${v}"`).join(';')).join('\r\n')
      // ĞšĞ¾Ğ½Ğ²ĞµÑ€Ñ‚Ğ¸Ñ€ÑƒĞµĞ¼ Ğ² Windows-1251
      const iconv = require('iconv-lite')
      return iconv.encode(csvString, 'win1251')
    }
  constructor(
    @InjectRepository(Category)
    private readonly categoriesRepo: Repository<Category>,
    @InjectRepository(Product)
    private readonly productsRepo: Repository<Product>,
    @InjectRepository(ProductImage)
    private readonly imagesRepo: Repository<ProductImage>,
    @InjectRepository(Stock)
    private readonly stockRepo: Repository<Stock>,
    @InjectRepository(Warehouse)
    private readonly warehousesRepo: Repository<Warehouse>,
    @InjectRepository(ArticleSequence)
    private readonly sequencesRepo: Repository<ArticleSequence>,
    @InjectRepository(BomItem)
    private readonly bomRepo: Repository<BomItem>,
    @InjectRepository(AuditLog)
    private readonly auditRepo: Repository<AuditLog>,
    @InjectRepository(User)
    private readonly usersRepo: Repository<User>,
    @InjectRepository(City)
    private readonly citiesRepo: Repository<City>,
    @InjectRepository(StoreProfile)
    private readonly storeProfilesRepo: Repository<StoreProfile>,
    private readonly dataSource: DataSource,
    private readonly objectStorage: ObjectStorageService,
    private readonly pricing: PricingService,
  ) {}

  private async getDiscountPercentForUser(user?: any | null): Promise<number> {
    if (!user || user?.role !== 'store') return 0
    const profile = await this.storeProfilesRepo.findOne({ where: { user: { id: user.id } } })
    const dp = Number((profile as any)?.discountPercent ?? 0)
    if (!Number.isFinite(dp)) return 0
    return Math.max(0, Math.min(100, Math.round(dp)))
  }

  // ----- Ğ­Ñ‚Ğ°Ğ¿ B: Â«Stock Ğ²ÑĞµĞ³Ğ´Ğ° ÑÑƒÑ‰ĞµÑÑ‚Ğ²ÑƒĞµÑ‚Â» -----

  private async ensureWarehouseCode(code: string): Promise<Warehouse> {
    const c = String(code).trim().toUpperCase()

    // TypeORM returns Entity | null; we keep the explicit typing to avoid TS overload confusion.
    let wh: Warehouse | null = await this.warehousesRepo.findOne({ where: { code: c } as any })

    if (!wh) {
      // Fallback safety â€” Ğ¿Ğ¾ ÑÑ‚Ğ°Ğ¿Ñƒ A ÑÑ‚Ğ¸ ÑĞºĞ»Ğ°Ğ´Ñ‹ Ğ´Ğ¾Ğ»Ğ¶Ğ½Ñ‹ Ğ±Ñ‹Ñ‚ÑŒ ÑĞ¾Ğ·Ğ´Ğ°Ğ½Ñ‹ bootstrap'Ğ¾Ğ¼.
      // `create()` has an overload for arrays, so we cast to the entity to prevent TS from inferring Warehouse[].
      wh = this.warehousesRepo.create({
        code: c,
        name: c,
        type: c as any,
        regionCode: '',
      } as any) as unknown as Warehouse
      await this.warehousesRepo.save(wh)
    }

    return wh!
  }

  private async ensureStockRow(product: Product, warehouseCode: string) {
    const wh = String(warehouseCode).trim().toUpperCase()
    // ensure warehouse exists (idempotent)
    await this.ensureWarehouseCode(wh)

    const existing = await this.stockRepo.findOne({ where: { warehouse: wh, product: { id: product.id } } as any })
    if (existing) return existing

    const row = this.stockRepo.create({
      warehouse: wh,
      product,
      qty: 0,
      reservedQty: 0,
      onOrderQty: 0,
      minQty: 0,
    } as any)
    return this.stockRepo.save(row)
  }

  private async writeAudit(
    userId: number | null,
    action: string,
    entity: string | null,
    meta: any,
  ) {
    try {
      const row = this.auditRepo.create({
        userId: userId ?? null,
        action,
        entity,
        meta: meta ?? null,
      })
      await this.auditRepo.save(row)
    } catch {
      // audit logging must never break business logic
    }
  }

  // ----- Ğ­Ñ‚Ğ°Ğ¿ 3: availabilityStatus + canOrder (Ğ²Ğ¸Ñ‚Ñ€Ğ¸Ğ½Ğ°) -----
  async computeAvailabilityForProduct(productId: number, quantity: number): Promise<{
    availabilityStatus: 'expected' | 'preorder' | 'in_stock' | 'low'
    canOrder: boolean
  }> {
    // finished stock
    // Ğ”Ğ¾Ğ±Ğ°Ğ²Ğ»ÑĞµĞ¼ quantity ĞºĞ°Ğº Ğ¿Ğ°Ñ€Ğ°Ğ¼ĞµÑ‚Ñ€
    // quantity Ñ‚ĞµĞ¿ĞµÑ€ÑŒ Ğ¿Ñ€Ğ¸Ñ…Ğ¾Ğ´Ğ¸Ñ‚ ĞºĞ°Ğº Ğ¿Ğ°Ñ€Ğ°Ğ¼ĞµÑ‚Ñ€
    const finishedRow = await this.stockRepo.findOne({
      where: { warehouse: WAREHOUSE_CODES.FINISHED, product: { id: productId } } as any,
    })

    const finishedFree = Math.max(0, Number(finishedRow?.qty ?? 0) - Number(finishedRow?.reservedQty ?? 0))

    // blanks availability via BOM (components stored in BLANKS warehouse)
    const bom = await this.bomRepo.find({ where: { productId } as any })

    let possibleFromBlanks = 0
    if (bom.length) {
      possibleFromBlanks = Number.POSITIVE_INFINITY
      for (const item of bom as any[]) {
        const needPerUnit = Math.max(0, Number(item.qty ?? 0))
        if (!needPerUnit) {
          possibleFromBlanks = 0
          break
        }

        const blankRow = await this.stockRepo.findOne({
          where: { warehouse: WAREHOUSE_CODES.BLANKS, product: { id: item.componentProductId } } as any,
        })

        const blankFree = Math.max(0, Number(blankRow?.qty ?? 0) - Number(blankRow?.reservedQty ?? 0))
        const canMake = Math.floor(blankFree / needPerUnit)
        possibleFromBlanks = Math.min(possibleFromBlanks, canMake)
      }

      if (!Number.isFinite(possibleFromBlanks)) possibleFromBlanks = 0
    }

    // Ğ¡Ñ‚Ğ°Ñ‚ÑƒÑ Ğ¸ Ğ²Ğ¾Ğ·Ğ¼Ğ¾Ğ¶Ğ½Ğ¾ÑÑ‚ÑŒ Ğ·Ğ°ĞºĞ°Ğ·Ğ°
    const totalAvailable = finishedFree + possibleFromBlanks;
    let availabilityStatus: 'in_stock' | 'low' | 'preorder' | 'expected' = 'expected';
    let canOrder = false;

    if (finishedFree >= 10) {
      availabilityStatus = 'in_stock';
      canOrder = totalAvailable >= quantity;
    } else if (finishedFree > 0 && finishedFree < 10) {
      availabilityStatus = 'low';
      canOrder = totalAvailable >= quantity;
    } else if (possibleFromBlanks > 0) {
      availabilityStatus = 'preorder';
      canOrder = totalAvailable >= quantity;
    } else {
      // If there is no BOM configured yet, allow made-to-order flow.
      // This keeps checkout available for products produced on demand.
      if (!bom.length) {
        availabilityStatus = 'preorder'
        canOrder = true
      } else {
        availabilityStatus = 'expected'
        canOrder = false
      }
    }

    return { availabilityStatus, canOrder };
  }

  async getCities(): Promise<{ cities: { code: string; name: string; regionCode: string }[] }> {
    // Ğ“Ğ¾Ñ€Ğ¾Ğ´Ğ° â€” Ğ¾Ñ‚Ğ´ĞµĞ»ÑŒĞ½Ğ°Ñ ÑĞ¿Ñ€Ğ°Ğ²Ğ¾Ñ‡Ğ½Ğ°Ñ Ñ‚Ğ°Ğ±Ğ»Ğ¸Ñ†Ğ°. ĞĞ½Ğ¸ Ğ¸ÑĞ¿Ğ¾Ğ»ÑŒĞ·ÑƒÑÑ‚ÑÑ Ğ² Ğ²Ğ¸Ñ‚Ñ€Ğ¸Ğ½Ğµ (Ğ²Ñ‹Ğ±Ğ¾Ñ€ Ğ³Ğ¾Ñ€Ğ¾Ğ´Ğ°)
    // Ğ¸ Ğ² Ğ¿Ğ¾Ğ»Ğµ product.city (Ğ¿Ñ€Ğ¸Ğ¾Ñ€Ğ¸Ñ‚Ğ¸Ğ·Ğ°Ñ†Ğ¸Ñ/Ñ„Ğ¸Ğ»ÑŒÑ‚Ñ€ Ğ²Ñ‹Ğ´Ğ°Ñ‡Ğ¸).
    const rows = await this.citiesRepo.find({ order: { name: 'ASC', code: 'ASC' } as any })
    return {
      cities: rows.map((c) => ({
        code: String(c.code).toUpperCase(),
        name: String(c.name),
        regionCode: String((c as any).regionCode || ''),
      })),
    }
  }

  async onModuleInit() {
    // Ensure existing categories always have a usable slug
    await this.ensureMissingCategorySlugs()

    // Simple seeding for development: create a couple of categories and products if DB is empty
    const count = await this.categoriesRepo.count()
    if (count > 0) return

    const createRoot = (slug: string, name: string, description?: string) =>
      this.categoriesRepo.create({ slug, name, description: description ?? null, parent: null, sortOrder: 0, isActive: true })

    const souvenirs = createRoot(
      'souvenirs',
      'Ğ¡ÑƒĞ²ĞµĞ½Ğ¸Ñ€Ñ‹',
      'ĞšĞ»Ğ°ÑÑĞ¸Ñ‡ĞµÑĞºĞ¸Ğµ ÑÑƒĞ²ĞµĞ½Ğ¸Ñ€Ñ‹ Ğ´Ğ»Ñ Ñ‚ÑƒÑ€Ğ¸ÑÑ‚Ğ¾Ğ² Ğ¸ ĞºĞ¾Ñ€Ğ¿Ğ¾Ñ€Ğ°Ñ‚Ğ¸Ğ²Ğ½Ñ‹Ñ… Ğ¿Ğ¾Ğ´Ğ°Ñ€ĞºĞ¾Ğ².',
    )
    const gifts = createRoot(
      'gifts',
      'ĞŸĞ¾Ğ´Ğ°Ñ€ĞºĞ¸',
      'ĞŸĞ¾Ğ´Ğ°Ñ€ĞºĞ¸ Ğ´Ğ»Ñ Ğ´Ñ€ÑƒĞ·ĞµĞ¹, ĞºĞ¾Ğ»Ğ»ĞµĞ³ Ğ¸ Ğ¿Ğ°Ñ€Ñ‚Ğ½Ñ‘Ñ€Ğ¾Ğ².',
    )

    // Example hierarchy requested by the client (can be edited/deleted in admin).
    const lighters = createRoot('lighters', 'Ğ—Ğ°Ğ¶Ğ¸Ğ³Ğ°Ğ»ĞºĞ¸')
    const magnets = createRoot('magnets', 'ĞœĞ°Ğ³Ğ½Ğ¸Ñ‚Ñ‹')

    await this.categoriesRepo.save([souvenirs, gifts, lighters, magnets])

    const makeChild = (parent: Category, slug: string, name: string, sortOrder: number) =>
      this.categoriesRepo.create({ slug, name, parent, sortOrder, isActive: true, description: null })

    await this.categoriesRepo.save([
      makeChild(lighters, 'lighters-metal', 'ĞœĞµÑ‚Ğ°Ğ»Ğ»', 1),
      makeChild(lighters, 'lighters-plastic', 'ĞŸĞ»Ğ°ÑÑ‚Ğ¸Ğº', 2),
      makeChild(lighters, 'lighters-gift', 'ĞŸĞ¾Ğ´Ğ°Ñ€Ğ¾Ñ‡Ğ½Ñ‹Ğµ', 3),
      makeChild(lighters, 'lighters-tourist', 'Ğ¢ÑƒÑ€Ğ¸ÑÑ‚Ğ¸Ñ‡ĞµÑĞºĞ¸Ğµ', 4),
      makeChild(lighters, 'lighters-piezo', 'ĞŸÑŒĞµĞ·Ğ¾', 5),
      makeChild(lighters, 'lighters-gas', 'Ğ“Ğ°Ğ·Ğ¾Ğ²Ñ‹Ğµ', 6),
      makeChild(magnets, 'magnets-plywood', 'Ğ¤Ğ°Ğ½ĞµÑ€Ğ°', 1),
      makeChild(magnets, 'magnets-mdf', 'ĞœĞ”Ğ¤', 2),
      makeChild(magnets, 'magnets-acrylic', 'ĞĞºÑ€Ğ¸Ğ»', 3),
      makeChild(magnets, 'magnets-multi', 'ĞœĞ½Ğ¾Ğ³Ğ¾ÑĞ»Ğ¾Ğ¹Ğ½Ñ‹Ğµ', 4),
      makeChild(magnets, 'magnets-interactive', 'Ğ˜Ğ½Ñ‚ĞµÑ€Ğ°ĞºÑ‚Ğ¸Ğ²Ğ½Ñ‹Ğµ', 5),
      makeChild(magnets, 'magnets-poured', 'Ğ—Ğ°Ğ»Ğ¸Ğ²Ğ½Ñ‹Ğµ', 6),
      makeChild(magnets, 'magnets-gypsum', 'Ğ“Ğ¸Ğ¿ÑĞ¾Ğ²Ñ‹Ğµ', 7),
      makeChild(magnets, 'magnets-volume', 'ĞĞ±ÑŠÑ‘Ğ¼Ğ½Ñ‹Ğµ', 8),
    ])

    const products: Product[] = []

    products.push(
      this.productsRepo.create({
        slug: 'magnet-moscow',
        name: 'ĞœĞ°Ğ³Ğ½Ğ¸Ñ‚ Â«ĞœĞ¾ÑĞºĞ²Ğ°Â»',
        article: 'SV-0001',
        description: 'ĞšĞµÑ€Ğ°Ğ¼Ğ¸Ñ‡ĞµÑĞºĞ¸Ğ¹ Ğ¼Ğ°Ğ³Ğ½Ğ¸Ñ‚ Ñ Ğ²Ğ¸Ğ´Ğ¾Ğ¼ ĞœĞ¾ÑĞºĞ²Ñ‹.',
        specs: {
          ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»: 'ĞšĞµÑ€Ğ°Ğ¼Ğ¸ĞºĞ°',
          Ğ Ğ°Ğ·Ğ¼ĞµÑ€: '7Ã—5 ÑĞ¼',
          Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°: 'ĞŸĞ°ĞºĞµÑ‚Ğ¸Ğº'
        },
        price: '350.00',
        isAvailable: true,
        popularity: 10,
        category: souvenirs
      }),
      this.productsRepo.create({
        slug: 'cup-logo',
        name: 'ĞšÑ€ÑƒĞ¶ĞºĞ° Ñ Ğ»Ğ¾Ğ³Ğ¾Ñ‚Ğ¸Ğ¿Ğ¾Ğ¼',
        article: 'SV-0002',
        description: 'Ğ‘ĞµĞ»Ğ°Ñ ĞºĞµÑ€Ğ°Ğ¼Ğ¸Ñ‡ĞµÑĞºĞ°Ñ ĞºÑ€ÑƒĞ¶ĞºĞ° Ñ Ğ²Ğ¾Ğ·Ğ¼Ğ¾Ğ¶Ğ½Ğ¾ÑÑ‚ÑŒÑ Ğ½Ğ°Ğ½ĞµÑĞµĞ½Ğ¸Ñ Ğ»Ğ¾Ğ³Ğ¾Ñ‚Ğ¸Ğ¿Ğ°.',
        specs: {
          ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»: 'ĞšĞµÑ€Ğ°Ğ¼Ğ¸ĞºĞ°',
          ĞĞ±ÑŠÑ‘Ğ¼: '330 Ğ¼Ğ»',
          Ğ£Ğ¿Ğ°ĞºĞ¾Ğ²ĞºĞ°: 'ĞšĞ°Ñ€Ñ‚Ğ¾Ğ½Ğ½Ğ°Ñ ĞºĞ¾Ñ€Ğ¾Ğ±ĞºĞ°'
        },
        price: '590.00',
        isAvailable: true,
        popularity: 25,
        category: gifts
      }),
      this.productsRepo.create({
        slug: 'tshirt-brand',
        name: 'Ğ¤ÑƒÑ‚Ğ±Ğ¾Ğ»ĞºĞ° Ñ„Ğ¸Ñ€Ğ¼ĞµĞ½Ğ½Ğ°Ñ',
        article: 'SV-0003',
        description: 'Ğ¥Ğ»Ğ¾Ğ¿ĞºĞ¾Ğ²Ğ°Ñ Ñ„ÑƒÑ‚Ğ±Ğ¾Ğ»ĞºĞ° Ñ Ğ¿Ñ€Ğ¸Ğ½Ñ‚Ğ¾Ğ¼.',
        specs: {
          ĞœĞ°Ñ‚ĞµÑ€Ğ¸Ğ°Ğ»: '100% Ñ…Ğ»Ğ¾Ğ¿Ğ¾Ğº',
          Ğ Ğ°Ğ·Ğ¼ĞµÑ€Ñ‹: 'Sâ€“XL',
          Ğ¦Ğ²ĞµÑ‚: 'Ğ‘ĞµĞ»Ñ‹Ğ¹'
        },
        price: '1290.00',
        isAvailable: false,
        popularity: 5,
        category: gifts
      })
    )

    const savedProducts = await this.productsRepo.save(products)

    const images: ProductImage[] = []

    for (const [index, product] of savedProducts.entries()) {
      images.push(
        this.imagesRepo.create({
          product,
          url: `https://placehold.co/600x400?text=Product+${index + 1}`,
          sortOrder: 0
        })
      )
    }

    await this.imagesRepo.save(images)
  }

  private slugify(input: string) {
    // Keep unicode letters (including Cyrillic) so URLs like /catalog/Ğ¼Ğ°Ğ³Ğ½Ğ¸Ñ‚Ñ‹ work.
    // Also keeps numbers. Replaces spaces with hyphens.
    const s = String(input ?? '')
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/[^\p{L}\p{N}-]+/gu, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
    return s || 'category'
  }

  private async ensureMissingCategorySlugs() {
    const missing = await this.categoriesRepo.find({ where: { slug: IsNull() } as any })
    if (!missing.length) return

    for (const c of missing) {
      // generate from name, but guarantee uniqueness
      const base = this.slugify(c.name)
      let candidate = base
      let i = 2
      // eslint-disable-next-line no-constant-condition
      while (true) {
        const exists = await this.categoriesRepo.findOne({ where: { slug: candidate } as any })
        if (!exists || exists.id === c.id) break
        candidate = `${base}-${i++}`
      }
      c.slug = candidate
    }
    await this.categoriesRepo.save(missing)
  }

  private safeJson<T>(raw: any, fallback: T): T {
    if (raw == null) return fallback
    if (typeof raw !== 'string') return fallback
    try {
      const parsed = JSON.parse(raw)
      return (parsed ?? fallback) as T
    } catch {
      return fallback
    }
  }

  private applySpecsFilters(qb: any, query: GetProductsQueryDto) {
    const specFilters = this.safeJson<Record<string, string[]>>(query.specs, {})
    const ranges = t×õêÚ$z{-®éÜj×p ¢6öç7B&WòÒÖævW"òÖævW"ævWE&W÷6—F÷'’…&öGV7B’¢F†—2ç&öGV7G5&Wğ¢òòÔ‚‡7Æ—E÷'B†'F–6ÆRÂrÒrÃ"“£¦–çB’v†W&R7Æ—E÷'B†'F–6ÆRÂrÒrÃ“Ó§&0¢6öç7B&÷rÒv—B&Wğ¢æ7&VFUVW'”'V–ÆFW"‚wr¢ç6VÆV7B‚$Ô‚„45B„åTÄÄ”b‡7Æ—E÷'B‡æ'F–6ÆRÂrÒrÂ"’Ârr’2–çB’’"ÂvÖ†çVÒr¢çv†W&R‚'7Æ—E÷'B‡æ'F–6ÆRÂrÒrÂ’Ò§&2"Â²&2Ò¢ææEv†W&R‚'æ'F–6ÆRâuå³Ó•Ò²Õ³Ó•Ò²r"¢ævWE&töæR‚ ¢6öç7BÖ†çVÒÒçVÖ&W"‡&÷sòæÖ†çVÒóò&÷sòæÖ†çVÒ’ÇÂ ¢&WGW&âÖ†çVÒ²¢Ğ ¢7–æ27&VFU&öGV7B†GFó¢7&VFU&öGV7DGFòÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢6öç7B6FVv÷'’Òv—BF†—2æ6FVv÷&–W5&Wòæf–æDöæR‡²v†W&S¢²–C¢GFòæ6FVv÷'”–BÒÒ¢–b‚6FVv÷'’’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚t6FVv÷'’æ÷Bf÷VæBr ¢6öç7B6—G’ÒGFòæ6—G’ò7G&–ær†GFòæ6—G’’çG&–Ò‚’çFõWW$66R‚’¢çVÆÀ¢6öç7B'F–6ÆU&rÒ7G&–ær‚†GFò2ç’’æ'F–6ÆRÇÂrr’çG&–Ò‚¢6öç7B'F–6ÆRÒ'F–6ÆU&rò'F–6ÆU&r¢†v—BF†—2ç&W6W'fTæW‡D'F–6ÆR†6—G’’’æ'F–6ÆP ¢6öç7BFW6—&VE6ÇVrÒ7G&–ær‚†GFò2ç’’ç6ÇVrÇÂGFòææÖRÇÂrr’çG&–Ò‚¢6öç7B6ÇVrÒv—BF†—2æÖ¶UVæ—VU&öGV7E6ÇVr†FW6—&VE6ÇVr ¢6öç7B&öGV7BÒF†—2ç&öGV7G5&Wòæ7&VFR‡°¢6ÇVrÀ¢æÖS¢GFòææÖRÀ¢'F–6ÆRÀ¢&–6S¢GFòç&–6RÀ¢òòçVÆÆ&ÆR–âD#²öÖ—Bv†Vâæ÷B&÷f–FV@¢vV–v‡C¢GFòçvV–v‡BÀ¢6—G’À¢FW67&—F–öã¢GFòæFW67&—F–öâóòçVÆÂÀ¢7V73¢GFòç7V72óòçVÆÂÀ¢—4f–Æ&ÆS¢GFòæ—4f–Æ&ÆRóòG'VRÀ¢—47F—fS¢GFòæ—47F—fRóòG'VRÀ¢¶–æC¢†GFòæ¶–æBÓÓÒv&Ææ²rÇÂGFòæ¶–æBÓÓÒvf–æ—6†VBr’òGFòæ¶–æB¢vf–æ—6†VBrÀ¢6FVv÷'’À¢÷VÆ&—G“¢À¢Ò ¢v—BF†—2ç&öGV7G5&Wòç6fR‡&öGV7B ¢òò
İ-ò#¢*µ7Fö6²-]=M=]--=],+²(	B--íí}MİR-í­‚7Fö6²G“Ó ¢6öç7B¶–æBÒ‡&öGV7B2ç’’æ¶–æBÓÓÒv&Ææ²ròv&Ææ²r¢vf–æ—6†VBp¢6öç7BF&vWEv&V†÷W6RÒ¶–æBÓÓÒv&Ææ²ròt$T„õU4Uô4ôDU2ä$Ääµ2¢t$T„õU4Uô4ôDU2äd”ä•4„T@¢v—BF†—2æVç7W&U7Fö6µ&÷r‡&öGV7BÂF&vWEv&V†÷W6R ¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ7&VFRrÂw&öGV7BrÂ°¢&öGV7D–C¢&öGV7Bæ–BÀ¢æÖS¢&öGV7BææÖRÀ¢6ÇVs¢&öGV7Bç6ÇVrÀ¢'F–6ÆS¢&öGV7Bæ'F–6ÆRÀ¢Ò¢6öç7B6fVBÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–C¢&öGV7Bæ–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢&WGW&â²&öGV7C¢6fVBĞ¢Ğ ¢7–æ2WFFU&öGV7B†–C¢çVÖ&W"ÂGFó¢WFFU&öGV7DGFòÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢6öç7B&öGV7BÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢–b‚&öGV7B’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚u&öGV7Bæ÷Bf÷VæBr ¢6öç7B&Vf÷&S¢ç’Ò°¢6ÇVs¢&öGV7Bç6ÇVrÀ¢æÖS¢&öGV7BææÖRÀ¢'F–6ÆS¢&öGV7Bæ'F–6ÆRÀ¢&–6S¢&öGV7Bç&–6RÀ¢vV–v‡C¢&öGV7BçvV–v‡BÀ¢6—G“¢&öGV7Bæ6—G’À¢FW67&—F–öã¢&öGV7BæFW67&—F–öâÀ¢7V73¢&öGV7Bç7V72À¢—4f–Æ&ÆS¢&öGV7Bæ—4f–Æ&ÆRÀ¢—47F—fS¢&öGV7Bæ—47F—fRÀ¢&6†—fVC¢‡&öGV7B2ç’’æ&6†—fVBóòfÇ6RÀ¢¶–æC¢&öGV7Bæ¶–æBÀ¢6FVv÷'”–C¢&öGV7Bæ6FVv÷'“òæ–BóòçVÆÂÀ¢Ğ ¢–b‡G—VöbGFòç6ÇVrÓÓÒw7G&–ærr’°¢6öç7BFW6—&VBÒ7G&–ær†GFòç6ÇVrÇÂrr’çG&–Ò‚’ÇÂ&öGV7Bç6ÇVp¢&öGV7Bç6ÇVrÒv—BF†—2æÖ¶UVæ—VU&öGV7E6ÇVr†FW6—&VBÂ–B¢Ğ¢–b‡G—VöbGFòææÖRÓÓÒw7G&–ærr’&öGV7BææÖRÒGFòææÖP¢–b‡G—VöbGFòæ'F–6ÆRÓÓÒw7G&–ærr’&öGV7Bæ'F–6ÆRÒGFòæ'F–6ÆP¢–b‡G—VöbGFòç&–6RÓÓÒw7G&–ærr’&öGV7Bç&–6RÒGFòç&–6P¢–b†GFòçvV–v‡BÓÒVæFVf–æVB’&öGV7BçvV–v‡BÒGFòçvV–v‡@¢–b†GFòæ6—G’ÓÒVæFVf–æVB’&öGV7Bæ6—G’ÒGFòæ6—G’ò7G&–ær†GFòæ6—G’’çG&–Ò‚’çFõWW$66R‚’¢çVÆÀ¢–b†GFòæFW67&—F–öâÓÒVæFVf–æVB’&öGV7BæFW67&—F–öâÒGFòæFW67&—F–öâóòçVÆÀ¢–b†GFòç7V72ÓÒVæFVf–æVB’&öGV7Bç7V72ÒGFòç7V72óòçVÆÀ¢–b‡G—VöbGFòæ—4f–Æ&ÆRÓÓÒv&ööÆVâr’&öGV7Bæ—4f–Æ&ÆRÒGFòæ—4f–Æ&ÆP¢–b‡G—Vöb†GFò2ç’’æ—47F—fRÓÓÒv&ööÆVâr’&öGV7Bæ—47F—fRÒ†GFò2ç’’æ—47F—fP¢–b‡G—Vöb†GFò2ç’’æ&6†—fVBÓÓÒv&ööÆVâr’‡&öGV7B2ç’’æ&6†—fVBÒ†GFò2ç’’æ&6†—fV@¢–b‡G—Vöb†GFò2ç’’æ¶–æBÓÓÒw7G&–ærr’°¢6öç7B²Ò7G&–ær‚†GFò2ç’’æ¶–æBÇÂrr’çG&–Ò‚’2ç¢–b†²ÓÓÒv&Ææ²rÇÂ²ÓÓÒvf–æ—6†VBr’&öGV7Bæ¶–æBÒ°¢Ğ ¢–b‚†GFò2ç’’æ6FVv÷'”–BÓÒVæFVf–æVB’°¢6öç7BæW‡D6FVv÷'”–BÒçVÖ&W"‚†GFò2ç’’æ6FVv÷'”–B¢–b„çVÖ&W"æ—4f–æ—FR†æW‡D6FVv÷'”–B’bbæW‡D6FVv÷'”–Bâ’°¢6öç7B6FVv÷'’Òv—BF†—2æ6FVv÷&–W5&Wòæf–æDöæR‡²v†W&S¢²–C¢æW‡D6FVv÷'”–BÒÒ¢–b‚6FVv÷'’’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚t6FVv÷'’æ÷Bf÷VæBr¢&öGV7Bæ6FVv÷'’Ò6FVv÷'¢ÒVÇ6R°¢²‡&öGV7B2ç’’æ6FVv÷'’ÒçVÆÀ¢Ğ¢Ğ ¢6öç7BgFW#¢ç’Ò°¢6ÇVs¢&öGV7Bç6ÇVrÀ¢æÖS¢&öGV7BææÖRÀ¢'F–6ÆS¢&öGV7Bæ'F–6ÆRÀ¢&–6S¢&öGV7Bç&–6RÀ¢vV–v‡C¢&öGV7BçvV–v‡BÀ¢6—G“¢&öGV7Bæ6—G’À¢FW67&—F–öã¢&öGV7BæFW67&—F–öâÀ¢7V73¢&öGV7Bç7V72À¢—4f–Æ&ÆS¢&öGV7Bæ—4f–Æ&ÆRÀ¢—47F—fS¢&öGV7Bæ—47F—fRÀ¢&6†—fVC¢‡&öGV7B2ç’’æ&6†—fVBóòfÇ6RÀ¢¶–æC¢&öGV7Bæ¶–æBÀ¢6FVv÷'”–C¢&öGV7Bæ6FVv÷'“òæ–BóòçVÆÂÀ¢Ğ ¢v—BF†—2ç&öGV7G5&Wòç6fR‡&öGV7B ¢òòVF—Bf–VÆBÖÆWfVÂ6†ævW0¢6öç7Bf–VÆG2Òö&¦V7Bæ¶W—2†gFW"¢f÷"†6öç7Bf–VÆBöbf–VÆG2’°¢6öç7BÒgFW%¶f–VÆEĞ¢6öç7B"Ò&Vf÷&U¶f–VÆEĞ¢6öç7B6†ævVBÒ¥4ôâç7G&–æv–g’†’ÓÒ¥4ôâç7G&–æv–g’†"¢–b‚6†ævVB’6öçF–çVP¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7BçWFFRrÂw&öGV7BrÂ°¢&öGV7D–C¢–BÀ¢f–VÆBÀ¢g&öÓ¢"À¢Fó¢À¢Ò¢Ğ ¢6öç7B6fVBÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢&WGW&â²&öGV7C¢6fVBĞ¢Ğ ¢ ¦7–æ2FVÆWFU&öGV7B†–C¢çVÖ&W"ÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢òò&6·v&BÖ6ö×F–&ÆS¢DTÄUDRæ÷r&6†—fW2&öGV7B–ç7FVBöb†&BFVÆWFRà¢6öç7B&öGV7BÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²v–ÖvW2uÒÒ¢–b‚&öGV7B’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚u&öGV7Bæ÷Bf÷VæBr ¢–b‚‡&öGV7B2ç’’æ&6†—fVB’°¢&WGW&â²ö³¢G'VRÂÇ&VG“¢G'VRĞ¢Ğ ¢òò6ögBwV&C¢–b&öGV7B—2&VfW&Væ6VB–â÷&FW'2÷"†27Fö6²ÂFòæ÷BÆÆ÷r†&BFVÆWF–öâà¢òòvR&6†—fR–ç7FVBÂ6ò†—7F÷'’öæÇ—F–72&VÖ–â–çF7Bà¢²‡&öGV7B2ç’’æ&6†—fVBÒG'VP¢v—BF†—2ç&öGV7G5&Wòç6fR‡&öGV7B ¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ&6†—fRrÂw&öGV7BrÂ°¢&öGV7D–C¢–BÀ¢æÖS¢&öGV7BææÖRÀ¢6ÇVs¢&öGV7Bç6ÇVrÀ¢'F–6ÆS¢&öGV7Bæ'F–6ÆRÀ¢Ò ¢&WGW&â²ö³¢G'VRĞ¢Ğ ¢ò¢ ¢¢
í}M"­½íÒ-í-­¢}]İí-¢­½"r­-½í=“ ¢¢Òİí-½’6ÇVr-½’²Ö6÷’¢¢Òİí-½’'F–6ÆR}]]râââ¢¢Ò—47F—fRÒfÇ6P¢¢ğ¢7–æ26ÆöæU&öGV7B€¢–C¢çVÖ&W"À¢W6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂÀ¢÷G3ó¢²f–VÆG3ó¢7G&–æuµÓ²–æ6ÇVFT–ÖvW3ó¢&ööÆVâÒÀ¢’°¢6öç7B7&2Òv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢–b‚7&2’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚u&öGV7Bæ÷Bf÷VæBr ¢6öç7BÆÆ÷vVDf–VÆG2ÒæWr6WB…°¢væÖRrÀ¢w&–6RrÀ¢wvV–v‡BrÀ¢v6—G’rÀ¢v6FVv÷'”–BrÀ¢v—4f–Æ&ÆRrÀ¢v¶–æBrÀ¢vFW67&—F–öârÀ¢w7V72rÀ¢Ò¢6öç7Bf–VÆG2Ò'&’æ—4'&’†÷G3òæf–VÆG2¢ò÷G2æf–VÆG2æf–ÇFW"‚†b’ÓâÆÆ÷vVDf–VÆG2æ†2…7G&–ær†b’’¢¢'&’æg&öÒ†ÆÆ÷vVDf–VÆG2¢6öç7B6†÷VÆD6÷’Ò†c¢7G&–ær’Óâf–VÆG2æ–æ6ÇVFW2†b¢6öç7B–æ6ÇVFT–ÖvW2Ò÷G3òæ–æ6ÇVFT–ÖvW2ÓÒVæFVf–æVBò÷G2æ–æ6ÇVFT–ÖvW2¢G'VP ¢6öç7B6—G’Ò7&2æ6—G’ò7G&–ær‡7&2æ6—G’’çG&–Ò‚’çFõWW$66R‚’¢çVÆÀ¢6öç7B'F–6ÆRÒ†v—BF†—2ç&W6W'fTæW‡D'F–6ÆR†6—G’’’æ'F–6ÆP¢6öç7B6ÇVrÒv—BF†—2æÖ¶UVæ—VU&öGV7E6ÇVr†G·7&2ç6ÇVwÒÖ6÷– ¢6öç7B6ÆöæRÒF†—2ç&öGV7G5&Wòæ7&VFR‡°¢6ÇVrÀ¢æÖS¢6†÷VÆD6÷’‚væÖRr’òG·7&2ææÖWÒ­íıò–¢	İí-½’-í-G¶'F–6ÆWÖÀ¢'F–6ÆRÀ¢&–6S¢6†÷VÆD6÷’‚w&–6Rr’ò7&2ç&–6R¢sãrÀ¢vV–v‡C¢6†÷VÆD6÷’‚wvV–v‡Br’ò7&2çvV–v‡B¢VæFVf–æVBÀ¢6—G“¢6†÷VÆD6÷’‚v6—G’r’ò6—G’¢çVÆÂÀ¢FW67&—F–öã¢6†÷VÆD6÷’‚vFW67&—F–öâr’ò‡7&2æFW67&—F–öâóòçVÆÂ’¢çVÆÂÀ¢7V73¢6†÷VÆD6÷’‚w7V72r’ò‡7&2ç7V72óòçVÆÂ’¢çVÆÂÀ¢—4f–Æ&ÆS¢6†÷VÆD6÷’‚v—4f–Æ&ÆRr’ò‡7&2æ—4f–Æ&ÆRóòG'VR’¢G'VRÀ¢òò}]İí-¢İ­½íÒ-]=M­½"Â}-í²İR½íÍ-Â--İ0¢—47F—fS¢fÇ6RÀ¢¶–æC¢6†÷VÆD6÷’‚v¶–æBr’ò‚‡7&2æ¶–æBÓÓÒv&Ææ²rÇÂ7&2æ¶–æBÓÓÒvf–æ—6†VBr’ò7&2æ¶–æB¢vf–æ—6†VBr’¢vf–æ—6†VBrÀ¢òò6FVv÷'’6â&RW†6ÇVFVB–â6ÆöæR÷F–öç2à¢6FVv÷'“¢6†÷VÆD6÷’‚v6FVv÷'”–Br’ò‡7&2æ6FVv÷'’óòçVÆÂ’¢çVÆÂÀ¢÷VÆ&—G“¢À¢Ò ¢v—BF†—2ç&öGV7G5&Wòç6fR†6ÆöæR ¢–b†–æ6ÇVFT–ÖvW2bb'&’æ—4'&’‡7&2æ–ÖvW2’bb7&2æ–ÖvW2æÆVæwF‚â’°¢6öç7B–ÖvW2Ò7&2æ–ÖvW0¢ç6Æ–6R‚¢ç6÷'B‚†Â"’Óâ†ç6÷'D÷&FW"óò’Ò†"ç6÷'D÷&FW"óò’¢æÖ‚†–Ör’Óà¢F†—2æ–ÖvW5&Wòæ7&VFR‡°¢W&Ã¢–ÖrçW&ÂÀ¢6÷'D÷&FW#¢–Örç6÷'D÷&FW"óòÀ¢&öGV7C¢6ÆöæRÀ¢Ò’À¢¢v—BF†—2æ–ÖvW5&Wòç6fR†–ÖvW2¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ–ÖvRæ6ÆöæRrÂw&öGV7BrÂ°¢&öGV7D–C¢6ÆöæRæ–BÀ¢6÷W&6U&öGV7D–C¢7&2æ–BÀ¢6÷VçC¢–ÖvW2æÆVæwF‚À¢Ò¢Ğ ¢òò6÷’$ôÒf÷"f–æ—6†VB&öGV7G26ò6ÆöæVB4µR¶VW2Æ–æ¶VB&Ææ·2à¢–b‚†6ÆöæR2ç’’æ¶–æBÓÓÒvf–æ—6†VBr’°¢6öç7B7&4&öÒÒv—BF†—2æ&öÕ&Wòæf–æB‡²v†W&S¢²&öGV7D–C¢7&2æ–BÒ2ç’Ò¢–b‡7&4&öÒæÆVæwF‚’°¢6öç7B&öÕ&÷w2Ò7&4&öÒæÖ‚‡ƒ¢ç’’Óà¢F†—2æ&öÕ&Wòæ7&VFR‡°¢&öGV7D–C¢6ÆöæRæ–BÀ¢6ö×öæVçE&öGV7D–C¢çVÖ&W"‡‚æ6ö×öæVçE&öGV7D–B’À¢G“¢7G&–ær‡‚çG’’À¢Ò’À¢¢v—BF†—2æ&öÕ&Wòç6fR†&öÕ&÷w2¢v—BF†—2çw&—FTVF—B‡W6W$–BÂw&öGV7Bæ&öÒæ6ÆöæRrÂw&öGV7BrÂ°¢&öGV7D–C¢6ÆöæRæ–BÀ¢6÷W&6U&öGV7D–C¢7&2æ–BÀ¢6÷VçC¢&öÕ&÷w2æÆVæwF‚À¢Ò¢Ğ¢Ğ¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ6ÆöæRrÂw&öGV7BrÂ°¢&öGV7D–C¢6ÆöæRæ–BÀ¢6÷W&6U&öGV7D–C¢7&2æ–BÀ¢æÖS¢6ÆöæRææÖRÀ¢6ÇVs¢6ÆöæRç6ÇVrÀ¢'F–6ÆS¢6ÆöæRæ'F–6ÆRÀ¢f–VÆG2À¢–æ6ÇVFT–ÖvW2À¢Ò¢6öç7B6fVBÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–C¢6ÆöæRæ–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢&WGW&â²&öGV7C¢6fVBĞ¢Ğ ¢7–æ2WÆöE&öGV7D–ÖvR‡&öGV7D–C¢çVÖ&W"Âf–ÆS¢ç’ÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢–b‚f–ÆR’°¢&WGW&â²ö³¢fÇ6RÂÖW76vS¢}
M²İRıí½=}]ÒrĞ¢Ğ ¢6öç7B&öGV7BÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–C¢&öGV7D–BÒÂ&VÆF–öç3¢²v–ÖvW2uÒÒ¢–b‚&öGV7B’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚u&öGV7Bæ÷Bf÷VæBr ¢6öç7BW6TÆö6ÂÒ‡&ö6W72æVçbäTä$ÄUôÄô4ÅõUÄôE2ÇÂrr’çFôÆ÷vW$66R‚’ÓÓÒwG'VRp ¢òòÒÒÒ7F÷&R–ÖvR†Æö6Â÷"ö&¦V7B7F÷&vR¢ÆWBW&Ã¢7G&–æp¢–b‡W6TÆö6Â’°¢6öç7BföÆFW"Ò¦ö–â‡&W6öÇfUWÆöG5&ö÷DF—"‚’Âw7FF–2rÂw&öGV7G2r¢–b‚g2æW†—7G57–æ2†föÆFW"’’g2æÖ¶F—%7–æ2†föÆFW"Â²&V7W'6—fS¢G'VRÒ ¢6öç7BW‡BÒW‡FæÖR…7G&–ær†f–ÆRæ÷&–v–æÆæÖRÇÂrr’’çFôÆ÷vW$66R‚’ÇÂræ&–âp¢6öç7BG2ÒFFRææ÷r‚¢6öç7B&æBÒÖF‚ç&æFöÒ‚’çFõ7G&–ærƒb’ç6Æ–6Rƒ"¢6öç7Bf–ÆVæÖRÒG·G7ÒÒG·&æGÒG¶W‡GÖ  ¢6öç7Bf–ÆUF‚Ò¦ö–â†föÆFW"Âf–ÆVæÖR¢g2çw&—FTf–ÆU7–æ2†f–ÆUF‚Âf–ÆRæ'VffW"¢W&ÂÒ÷WÆöG2÷7FF–2÷&öGV7G2òG¶f–ÆVæÖWÖ ¢ÒVÇ6R°¢òòWÆöBFò–æFW‚ö&¦V7B7F÷&vR…32Ö6ö×F–&ÆR’à¢òò–bö&¦V7B7F÷&vR—2Vç&V6†&ÆRöFVæ–VBvRF‡&÷r6ÆV"C–ç7FVBöb†æv–ærà¢G'’°¢6öç7BWÆöFVBÒv—BF†—2æö&¦V7E7F÷&vRçWÆöEV&Æ–2‡°¢'VffW#¢f–ÆRæ'VffW"À¢Ö–ÖWG—S¢f–ÆRæÖ–ÖWG—RÀ¢÷&–v–æÆæÖS¢f–ÆRæ÷&–v–æÆæÖRÀ¢&Vf—ƒ¢w&öGV7G2rÀ¢Ò¢W&ÂÒWÆöFVBçW&À¢Ò6F6‚†S¢ç’’°¢6öç7B×6rÒSòææÖRòG¶RææÖWÓ¢G¶RæÖW76vRÇÂwWÆöBf–ÆVBwÖ¢SòæÖW76vRÇÂwWÆöBf–ÆVBp¢F‡&÷ræWr&E&WVW7DW†6WF–öâ†	İR=M½íÂ}==}-Â}ím]İR"í½­ââG¶×6wÖ¢Ğ¢Ğ ¢6öç7B7W'&VçDÖ‚ÒÖF‚æÖ‚ƒÂâââ‡&öGV7Bæ–ÖvW2ÇÂµÒ’æÖ‚†’’ÓâçVÖ&W"†’ç6÷'D÷&FW"’ÇÂ’¢6öç7B–ÖvRÒF†—2æ–ÖvW5&Wòæ7&VFR‡°¢&öGV7BÀ¢W&ÂÀ¢6÷'D÷&FW#¢7W'&VçDÖ‚²À¢Ò¢v—BF†—2æ–ÖvW5&Wòç6fR†–ÖvR ¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ–ÖvRçWÆöBrÂw&öGV7BrÂ°¢&öGV7D–BÀ¢–ÖvT–C¢–ÖvRæ–BÀ¢W&Ã¢–ÖvRçW&ÂÀ¢6÷'D÷&FW#¢–ÖvRç6÷'D÷&FW"À¢Ò ¢6öç7B6fVBÒv—BF†—2ç&öGV7G5&Wòæf–æDöæR‡²v†W&S¢²–C¢&öGV7D–BÒÂ&VÆF–öç3¢²v6FVv÷'’rÂv–ÖvW2uÒÒ¢&WGW&â²&öGV7C¢6fVBĞ¢Ğ ¢7–æ2WFFT–ÖvR†–C¢çVÖ&W"ÂGFó¢WFFT–ÖvTGFòÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢6öç7B–ÖvRÒv—BF†—2æ–ÖvW5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²w&öGV7BuÒÒ¢–b‚–ÖvR’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚t–ÖvRæ÷Bf÷VæBr¢6öç7B&Vf÷&U6÷'BÒ–ÖvRç6÷'D÷&FW ¢–b†GFòç6÷'D÷&FW"ÓÒVæFVf–æVB’–ÖvRç6÷'D÷&FW"ÒGFòç6÷'D÷&FW ¢v—BF†—2æ–ÖvW5&Wòç6fR†–ÖvR ¢–b†GFòç6÷'D÷&FW"ÓÒVæFVf–æVBbb&Vf÷&U6÷'BÓÒ–ÖvRç6÷'D÷&FW"’°¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ–ÖvRç&V÷&FW"rÂw&öGV7BrÂ°¢&öGV7D–C¢–ÖvRç&öGV7Còæ–BóòçVÆÂÀ¢–ÖvT–C¢–ÖvRæ–BÀ¢g&öÓ¢&Vf÷&U6÷'BÀ¢Fó¢–ÖvRç6÷'D÷&FW"À¢Ò¢Ğ¢&WGW&â²–ÖvRĞ¢Ğ ¢7–æ2FVÆWFT–ÖvR†–C¢çVÖ&W"ÂW6W$–C¢çVÖ&W"ÂçVÆÂÒçVÆÂ’°¢6öç7B–ÖvRÒv—BF†—2æ–ÖvW5&Wòæf–æDöæR‡²v†W&S¢²–BÒÂ&VÆF–öç3¢²w&öGV7BuÒÒ¢–b‚–ÖvR’F‡&÷ræWræ÷Df÷VæDW†6WF–öâ‚t–ÖvRæ÷Bf÷VæBr ¢v—BF†—2çw&—FTVF—B‡W6W$–BÂv6FÆörç&öGV7Bæ–ÖvRæFVÆWFRrÂw&öGV7BrÂ°¢&öGV7D–C¢–ÖvRç&öGV7Còæ–BóòçVÆÂÀ¢–ÖvT–C¢–ÖvRæ–BÀ¢W&Ã¢–ÖvRçW&ÂÀ¢6÷'D÷&FW#¢–ÖvRç6÷'D÷&FW"À¢Ò ¢v—BF†—2æ–ÖvW5&Wòç&VÖ÷fR†–ÖvR¢&WGW&â²ö³¢G'VRĞ¢Ğ ¢7–æ2vWE&öGV7D†—7F÷'’‡&öGV7D–C¢çVÖ&W"ÂÆ–Ö—BÒ#’°¢6öç7B&÷w2Òv—BF†—2æVF—E&Wğ¢æ7&VFUVW'”'V–ÆFW"‚vr¢æÆVgD¦ö–â…W6W"ÂwRrÂwRæ–BÒçW6W$–Br¢ç6VÆV7B…°¢væ–B2–BrÀ¢væ7F–öâ27F–öârÀ¢væVçF—G’2VçF—G’rÀ¢væÖWF2ÖWFrÀ¢væ7&VFVDB27&VFVDBrÀ¢vçW6W$–B2W6W$–BrÀ¢wRææÖR2W6W$æÖRrÀ¢wRæVÖ–Â2W6W$VÖ–ÂrÀ¢Ò¢çv†W&R‚væVçF—G’Ò¦VçF—G’rÂ²VçF—G“¢w&öGV7BrÒ¢ææEv†W&R‚&æÖWFÓãâw&öGV7D–BrÒ§–B"Â²–C¢7G&–ær‡&öGV7D–B’Ò¢æ÷&FW$'’‚væ7&VFVDBrÂtDU42r¢æÆ–Ö—B†Æ–Ö—B¢ævWE&tÖç’‚ ¢6öç7BWfVçG2Ò&÷w2æÖ‚‡#¢ç’’Óâ‡°¢–C¢çVÖ&W"‡"æ–B’À¢7F–öã¢"æ7F–öâÀ¢7&VFVDC¢"æ7&VFVDBÀ¢W6W#¢"çW6W$–Bò²–C¢çVÖ&W"‡"çW6W$–B’ÂæÖS¢"çW6W$æÖRÇÂ"çW6W$VÖ–ÂÇÂ2G·"çW6W$–GÖÒ¢çVÆÂÀ¢ÖWF¢"æÖWFóòçVÆÂÀ¢Ò’ ¢&WGW&â²WfVçG2Ğ¢Ğ§Ğ 