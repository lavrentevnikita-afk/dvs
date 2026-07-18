import { Injectable } from '@nestjs/common'
import { InjectRepository } from '@nestjs/typeorm'
import { Repository } from 'typeorm'
import { Stock } from '../b2b/stock.entity'
import { Product } from '../catalog/product.entity'
import { OpsService } from '../ops/ops.service'

@Injectable()
export class AdminWarehouseService {
  constructor(
    private readonly ops: OpsService,
    @InjectRepository(Product)
    private readonly productsRepo: Repository<Product>,
  ) {}

  async listItems(params: {
    warehouse: 'BLANKS' | 'FINISHED' | 'DEFECT'
    deficitOnly?: string
    withReservedOnly?: string
    q?: string
    categoryId?: string
    page?: string
    perPage?: string
  }) {
    const wh = String(params.warehouse).trim().toUpperCase() as any
    await this.ops.ensureWarehouse(wh)

    // Map logical warehouses to catalog product kinds.
    // BLANKS -> blanks (заготовки), FINISHED/DEFECT -> finished (готовые изделия/брак)
    const kind: 'blank' | 'finished' = wh === 'BLANKS' ? 'blank' : 'finished'
    const deficitOnly = ['1', 'true'].includes(String(params.deficitOnly || '').toLowerCase())
    const withReservedOnly = ['1', 'true'].includes(String(params.withReservedOnly || '').toLowerCase())
    const page = Math.max(1, Number(params.page || 1))
    const perPage = Math.min(200, Math.max(10, Number(params.perPage || 20)))

    const qb = this.productsRepo
      .createQueryBuilder('p')
      .leftJoin(Stock, 's', 's.productId = p.id AND s.warehouse = :wh', { wh })
      .leftJoin('p.category', 'c')
      .where('p.isActive = :isActive', { isActive: true })
      .andWhere('p.kind = :kind', { kind })

    const q = String(params.q || '').trim()
    if (q) {
      qb.andWhere('(p.name ILIKE :q OR p.article ILIKE :q)', { q: `%${q}%` })
    }

    const categoryId = Number(params.categoryId || 0)
    if (Number.isFinite(categoryId) && categoryId > 0) {
      qb.andWhere('c.id = :categoryId', { categoryId })
    }

    if (withReservedOnly) {
      qb.andWhere('COALESCE(s.reservedQty, 0) > 0')
    }

    if (deficitOnly) {
      if (wh === 'BLANKS') {
        qb.andWhere('((COALESCE(s.qty, 0) - COALESCE(s.reservedQty, 0)) <= 0 OR COALESCE(s.onOrderQty, 0) > 0 OR (COALESCE(s.minQty, 0) > 0 AND (COALESCE(s.qty, 0) - COALESCE(s.reservedQty, 0)) < COALESCE(s.minQty, 0)))')
      } else {
        qb.andWhere('(COALESCE(s.qty, 0) - COALESCE(s.reservedQty, 0)) <= 0')
      }
    }

    const total = await qb.getCount()

    const rows = await qb
      .clone()
      .select([
        'p.id AS product_id',
        'p.name AS product_name',
        'p.article AS product_article',
        'p.kind AS product_kind',
        'COALESCE(s.qty, 0) AS stock_qty',
        'COALESCE(s.reservedQty, 0) AS stock_reserved',
        'COALESCE(s.minQty, 0) AS stock_min',
        'COALESCE(s.onOrderQty, 0) AS stock_on_order',
      ])
      .orderBy('p.name', 'ASC')
      .skip((page - 1) * perPage)
      .take(perPage)
      .getRawMany()

    const items = rows.map((row: any) => {
      const qty = Number(row?.stock_qty || 0)
      const reserved = Number(row?.stock_reserved || 0)
      const free = Math.max(0, qty - reserved)
      const min = Number(row?.stock_min || 0)
      const onOrder = Number(row?.stock_on_order || 0)

      const base: any = {
        product: {
          id: Number(row?.product_id),
          name: String(row?.product_name || ''),
          sku: String(row?.product_article || ''),
          kind: String(row?.product_kind || ''),
        },
        qty,
        reserved,
        free,
      }

      if (wh === 'BLANKS') {
        base.purchaseNeeded = Boolean(free <= 0 || onOrder > 0 || (min > 0 && free < min))
      }

      return base
    })

    return {
      warehouse: wh,
      items,
      pagination: {
        page,
        perPage,
        total,
        totalPages: Math.max(1, Math.ceil(total / perPage)),
      },
    }
  }

  async listMovements(params: {
    warehouse: 'BLANKS' | 'FINISHED' | 'DEFECT'
    productId?: string
    orderId?: string
    workOrderId?: string
    dateFrom?: string
    dateTo?: string
    page?: string
    perPage?: string
  }) {
    // Delegate to OpsService movement log, but keep endpoint under /api/admin/warehouse
    return this.ops.listMovements({
      warehouse: params.warehouse,
      productId: params.productId,
      orderId: params.orderId,
      workOrderId: params.workOrderId,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      page: params.page,
      perPage: params.perPage,
    })
  }
}
