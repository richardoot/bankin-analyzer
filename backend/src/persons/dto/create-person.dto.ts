import { IsNotEmpty, IsString } from 'class-validator'

export class CreatePersonDto {
  /** Person name */
  @IsString()
  @IsNotEmpty()
  name!: string
}
