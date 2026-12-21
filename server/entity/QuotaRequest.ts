import type { QuotaRequestType } from '@server/constants/quotaRequest';
import { QuotaRequestStatus } from '@server/constants/quotaRequest';
import { User } from '@server/entity/User';
import { DbAwareColumn, resolveDbType } from '@server/utils/DbColumnHelper';
import {
  Column,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * A request from a user to have their movie or TV request quota raised.
 * Users with the Manage Users permission can approve or decline it.
 */
@Entity()
export class QuotaRequest {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ type: 'varchar' })
  public type: QuotaRequestType;

  @Column({ type: 'integer', default: QuotaRequestStatus.PENDING })
  @Index()
  public status: QuotaRequestStatus;

  /** Limit the user had when they made the request (0 = unlimited) */
  @Column({ type: 'integer', default: 0 })
  public currentLimit: number;

  /** Limit the user asked for */
  @Column({ type: 'integer' })
  public requestedLimit: number;

  /** Limit that was actually granted, set on approval */
  @Column({ type: 'integer', nullable: true })
  public approvedLimit?: number | null;

  @Column({ type: 'varchar', nullable: true })
  public reason?: string | null;

  @ManyToOne(() => User, {
    eager: true,
    onDelete: 'CASCADE',
  })
  @Index()
  public requestedBy: User;

  @ManyToOne(() => User, {
    eager: true,
    onDelete: 'SET NULL',
    nullable: true,
  })
  public modifiedBy?: User | null;

  @DbAwareColumn({ type: 'datetime', default: () => 'CURRENT_TIMESTAMP' })
  public createdAt: Date;

  @UpdateDateColumn({
    type: resolveDbType('datetime'),
    default: () => 'CURRENT_TIMESTAMP',
  })
  public updatedAt: Date;

  constructor(init?: Partial<QuotaRequest>) {
    Object.assign(this, init);
  }
}

export default QuotaRequest;
