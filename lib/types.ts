/**
 * Доменные типы приложения группировки товаров.
 */

/** Товар, разобранный из CSV. */
export interface Product {
  /** Суррогатный PK в IndexedDB. goods_id не может быть PK — он уникален лишь внутри файла. */
  id: number;
  datasetId: number;
  /** Порядковый номер строки в исходном файле — по нему восстанавливается порядок экспорта. */
  order: number;

  goodsId: string;
  /** Исходное название товара. Используется как название группы по умолчанию. */
  goodsTitle: string;
  /** Оригинальное название из CSV — не меняется при переименованиях. */
  originalGoodsTitle?: string;
  /** Название на українській — завантажується из колонки goods_title_uk. */
  goodsTitleUk?: string;
  /** Оригинальное название на українській из CSV. */
  originalGoodsTitleUk?: string;
  /** Оригинальный цвет из CSV. */
  originalColor?: string | null;
  goodsArticle: string;
  /** Цена из файла (GOODS_PRICE). В старых файлах может отсутствовать. */
  goodsPrice?: string;
  producersTitle: string;
  /** Текущая категория. В потоке Categories после перехода совпадает с целевой. */
  categoryId: string;
  categoryTitle: string;
  /** Исходная категория из файла — не меняется при разнесении по категориям. */
  originalCategoryId?: string;
  originalCategoryTitle?: string;
  sellerTitle: string;
  gomerSyncSourceId: string;

  /** Модель для группировки. Справочное поле: в кластеризации не участвует. */
  mdg: string | null;
  description: string | null;

  size: string | null;
  color: string | null;
  /** Цвет предложен сервисом, а не пришёл из CSV. */
  colorSource?: "suggested";
  height: string | null;
  ean: string | null;

  /** URL фото товара, разобранные из python-листа. */
  imageUrls: string[];
}

export type TitleSource = "derived" | "manual" | "llm";

/** Группа товаров. */
export interface Group {
  id: number;
  datasetId: number;
  /** Постоянный номер группы внутри файла. Не меняется при переименовании и переносах. */
  number: number;
  /** Отображаемое название. По умолчанию — исходный заголовок первого товара. */
  title: string;
  /** Исходный goods_title первого товара — для будущей LLM-генерации. */
  titleRaw: string;
  /** Нормализованное название — по нему определяется совпадение для слияния. */
  titleKey: string;
  titleSource: TitleSource;

  categoryId: string;
  categoryTitle: string;

  /** Товары группы. Единственный источник истины по принадлежности. */
  productIds: number[];
  order: number;

  /** Группа изменена вручную: авто-объединение её не трогает. */
  manual?: boolean;
}

/** Этап обработки файла. */
export type DatasetStage = "categories" | "grouping";

/** Откуда пришёл файл: обычная группировка или поток категорий. */
export type DatasetFlow = "grouping" | "categories";

/**
 * Категория справочника.
 *
 * `title` — единственное поле для отображения (`titleUk ?? titleRu ?? текст,
 * введённый вручную`), варианты на двух языках нужны для мультиязычного поиска.
 */
export interface CategoryRef {
  id: string;
  title: string;
  /** Название из categorise.json (category_title_ru). */
  titleRu?: string;
  /** Название из categorise.json (category_title_uk). */
  titleUk?: string;
}

/** Запись глобального справочника категорий. */
export interface CategoryEntry extends CategoryRef {
  /** Служебное поле сида: правки пользователя переживают обновление json. */
  source: "seed" | "user";
}

/** Импортированный файл. */
export interface Dataset {
  id: number;
  name: string;
  importedAt: number;
  rowCount: number;
  groupCount: number;
  /** Сколько групп было слито автоматически по совпадению названий. */
  autoMergedCount: number;
  /** Стоимость запросов к ИИ для этого файла, USD. */
  aiCostUsd?: number;
  /** Сколько раз вручную запускалась очистка названий. */
  aiCleanupRuns?: number;
  /** Сопоставление полей приложения с найденными колонками. */
  columnMap: ColumnMapping[];
  /** Исходный заголовок файла — для превью и повторного маппинга. */
  header: string[];
  /** Этап обработки. У старых файлов отсутствует и считается группировкой. */
  stage?: DatasetStage;
  /** Поток, в котором создан файл. */
  flow?: DatasetFlow;
  /** Файл категорий, из которого собрана группировка. */
  sourceDatasetId?: number;
  /** Количество кластеров на этапе категорий. */
  clusterCount?: number;
  /**
   * Номер заявки в Lisa (`bpm_number` из адреса Gomer). Приходит из
   * расширения вместе с ID товаров; нужен для загрузки файла в Krusty.
   */
  taskId?: string;
}

/** Что известно о загрузке помимо самих товаров. */
export interface ImportContext {
  taskId?: string;
  /** Продавец со страницы Gomer — для имени файла, если нет заявки. */
  seller?: string;
}

/** Кластер товаров на этапе разнесения по категориям. */
export interface CategoryCluster {
  id: number;
  datasetId: number;
  /** Постоянный номер кластера внутри файла. */
  number: number;
  /** Отображаемое название на русском. */
  title: string;
  /** Отображаемое название на українській. */
  titleUk?: string;
  order: number;
  productIds: number[];
  /** Одна категория, выбранная для всей группы. Null — оставить как есть. */
  targetCategoryId: string | null;
  targetCategoryTitle: string | null;
  /** Кластер изменён вручную. */
  manual?: boolean;
  /** Состав группы менялся: объединение, разделение или отделение товаров. */
  regrouped?: boolean;
  /** Пользователь просмотрел группу и отметил, что с ней всё в порядке. */
  reviewed?: boolean;
}

/** Кластер до записи в БД. */
export type NewCategoryCluster = Omit<
  CategoryCluster,
  "id" | "datasetId"
>;

/** Как поле приложения сопоставлено с колонкой файла. */
export interface ColumnMapping {
  /** Ключ поля приложения. */
  field: ColumnField;
  /** Отображаемое имя поля. */
  label: string;
  /** Найденные колонки (их может быть несколько — один атрибут с разными ID). */
  columns: string[];
  /** Колонка, значение которой берётся по умолчанию. */
  primary: string | null;
  /** Поле отсутствует в файле — не ошибка, значение будет null. */
  missing: boolean;
  /** Поле найдено, но не влияет на группировку (справочное). */
  informational?: boolean;
}

export type ColumnField =
  | "goodsId"
  | "goodsTitle"
  | "goodsTitleUk"
  | "goodsArticle"
  | "goodsPrice"
  | "producersTitle"
  | "categoryId"
  | "categoryTitle"
  | "sellerTitle"
  | "gomerSyncSourceId"
  | "mdg"
  | "description"
  | "size"
  | "color"
  | "height"
  | "ean"
  | "imageUrls";

/** Товар до записи в БД — без суррогатного id. */
export type ParsedProduct = Omit<Product, "id" | "datasetId">;

/** Товар, готовый к записи: без id и datasetId, их проставит хранилище. */
export type NewProduct = Omit<Product, "id" | "datasetId">;

/** Группа, готовая к записи: без id, id проставит хранилище. */
export type NewGroup = Omit<Group, "id">;

/** Группа для массовой записи: datasetId проставит хранилище. */
export type NewGroupForDataset = Omit<Group, "id" | "datasetId">;

