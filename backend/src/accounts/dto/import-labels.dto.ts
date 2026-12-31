import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator'

export class ImportLabelsDto {
  /** The distinct values of an export's `Compte` column. */
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  labels!: string[]
}

export class ImportLabelDto {
  /** The label, as the export writes it */
  label!: string

  /** The account it stands for, null when it has never been seen */
  accountId!: string | null

  /** That account's current name */
  accountName!: string | null
}
