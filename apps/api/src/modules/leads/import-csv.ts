import { parse } from "csv-parse/sync";
import { LeadApiError } from "./http.js";

export const MAX_LEAD_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_LEAD_IMPORT_ROWS = 5000;

export const LEAD_IMPORT_HEADERS = [
  "Phone Number",
  "Lead Source",
  "State",
  "Branch",
  "Full Name",
  "Parent Name",
  "Date of Birth",
  "Gender",
  "Neet Score",
  "H.S Score",
  "H.S PassYear",
  "Address",
  "Alternative No.",
  "Email",
  "Enquiry Date",
] as const;

const headerKeys: Record<(typeof LEAD_IMPORT_HEADERS)[number], string> = {
  "Phone Number": "phone",
  "Lead Source": "source",
  State: "state",
  Branch: "branch",
  "Full Name": "name",
  "Parent Name": "parentname",
  "Date of Birth": "dateofbirth",
  Gender: "gender",
  "Neet Score": "neetscore",
  "H.S Score": "hsscore",
  "H.S PassYear": "hspassyear",
  Address: "address",
  "Alternative No.": "alternatephone",
  Email: "email",
  "Enquiry Date": "enquirydate",
};

const fieldAliases: Record<string, string> = {
  phonenumber: "phone",
  leadsource: "source",
  fullname: "name",
  alternativeno: "alternatephone",
};
const supportedHeaders = new Set([
  "phone",
  "source",
  "state",
  "branch",
  "name",
  "parentname",
  "dateofbirth",
  "gender",
  "neetscore",
  "hsscore",
  "hspassyear",
  "address",
  "alternatephone",
  "email",
  "enquirydate",
  "status",
  "course",
  "purpose",
  "purposenote",
  "campaign",
  "owner",
  "assignedto",
  "nextfollowupat",
]);

export const normalizeImportHeader = (header: string) => {
  const normalized = header
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s./]/g, "");
  return fieldAliases[normalized] ?? normalized;
};

export const importRowValue = (values: Record<string, string>, key: string) => {
  const legacyKeys: Record<string, string> = {
    phone: "phonenumber",
    source: "leadsource",
    name: "fullname",
    alternatephone: "alternativeno",
  };
  return values[key] ?? values[legacyKeys[key] ?? ""] ?? "";
};

export type ParsedLeadImportRow = {
  rowNumber: number;
  values: Record<string, string>;
};

export type DynamicImportHeader = {
  index: number;
  label: string;
};

export type ParsedDynamicLeadImportCsv = {
  headers: DynamicImportHeader[];
  rows: ParsedLeadImportRow[];
  warnings: string[];
};

export const sanitizeImportText = (value: string) =>
  /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

type CsvRecord = { record: string[]; info: { lines: number } };
type ReadCsvResult = {
  headers: string[];
  keys: string[];
  records: CsvRecord[];
};

const readImportCsv = (
  fileName: string,
  data: Buffer,
  actualFieldName?: string,
  /** Accept rows that end early and drop fully blank rows. */
  allowShortRows = false,
): ReadCsvResult => {
  if (!/\.csv$/i.test(fileName))
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "Only CSV files are allowed",
    );
  if (!data.length)
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "CSV file is empty or invalid",
    );

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "CSV file must use UTF-8 encoding",
    );
  }
  if (text.includes("\u0000"))
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "Only valid CSV text files are allowed",
    );
  const content = text.replace(/^\uFEFF/, "");
  const firstNonEmptyLine = content
    .split(/\r\n|\n|\r/)
    .find((line) => line.trim());
  if (
    !content.trim() ||
    !/[\r\n]/.test(content) ||
    !firstNonEmptyLine?.includes(",")
  )
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "Only valid CSV text files are allowed",
    );
  if (actualFieldName && actualFieldName !== "file")
    throw new LeadApiError(
      400,
      "FILE_REQUIRED",
      'Upload the CSV using the "file" field',
    );

  let records: CsvRecord[];
  try {
    records = parse(content, {
      bom: true,
      info: true,
      skip_empty_lines: true,
      relax_column_count: false,
      relax_column_count_less: allowShortRows,
      skip_records_with_empty_values: allowShortRows,
      max_record_size: 64 * 1024,
    }) as unknown as CsvRecord[];
  } catch {
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "CSV content is malformed",
    );
  }
  if (records.length < 2)
    throw new LeadApiError(
      400,
      "INVALID_FILE_TYPE",
      "CSV must contain a header and at least one data row",
    );

  const headers = records[0].record.map((header) =>
    header.replace(/^\uFEFF/, "").trim(),
  );
  return { headers, keys: headers.map(normalizeImportHeader), records };
};

export const parseLeadImportCsv = (
  fileName: string,
  data: Buffer,
  actualFieldName?: string,
) => {
  const {
    headers: normalizedHeaders,
    keys: normalizedKeys,
    records,
  } = readImportCsv(fileName, data, actualFieldName);

  const blankHeaderColumns = normalizedHeaders.flatMap((header, index) =>
    header ? [] : [String(index + 1)],
  );
  const unknown = normalizedHeaders.filter(
    (header, index) => header && !supportedHeaders.has(normalizedKeys[index]),
  );
  const seen = new Set<string>();
  const duplicates = normalizedHeaders.filter((header, index) => {
    const key = normalizedKeys[index];
    if (!header || !supportedHeaders.has(key)) return false;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  const required = ["phone", "source", "branch"];
  const missing = required.filter((key) => !normalizedKeys.includes(key));
  const problems = [
    ...(blankHeaderColumns.length
      ? [`Blank headers at column(s): ${blankHeaderColumns.join(", ")}`]
      : []),
    ...(unknown.length ? [`Unknown headers: ${unknown.join(", ")}`] : []),
    ...(duplicates.length
      ? [`Duplicate headers: ${[...new Set(duplicates)].join(", ")}`]
      : []),
    ...(missing.length
      ? [
          `Missing headers: ${missing.map((key) => LEAD_IMPORT_HEADERS.find((header) => headerKeys[header] === key) ?? key).join(", ")}`,
        ]
      : []),
  ];
  if (problems.length)
    throw new LeadApiError(
      400,
      "INVALID_CSV_HEADERS",
      `CSV headers do not match the template. ${problems.join(". ")}`,
    );
  if (records.length - 1 > MAX_LEAD_IMPORT_ROWS)
    throw new LeadApiError(
      400,
      "TOO_MANY_ROWS",
      `CSV has too many rows (max ${MAX_LEAD_IMPORT_ROWS})`,
    );

  const rows = records.slice(1).map(({ record, info }) => ({
    rowNumber: info.lines,
    values: Object.fromEntries(
      normalizedKeys.map((key, column) => [key, record[column] ?? ""]),
    ),
  }));
  return { headers: normalizedHeaders, warnings: [] as string[], rows };
};

export const AGENT_STUDENT_IMPORT_HEADERS = [
  "First Name", "Middle Name", "Last Name", "Father Name", "Mobile", "Email",
  "Date of Birth", "Gender", "Address", "Branch", "State", "Country", "College", "Agent",
] as const;

const agentStudentHeaderAliases: Record<string, string> = {
  firstname: "firstname", first: "firstname", middlename: "middlename", lastname: "lastname",
  fathername: "fathername", parentname: "fathername", mobile: "phone", mobileno: "phone", phone: "phone", phonenumber: "phone",
  email: "email", dateofbirth: "dob", dob: "dob", gender: "gender", address: "address",
  branch: "branch", branchid: "branch", branchidorname: "branch", state: "state", stateid: "state", stateidorname: "state", country: "country", college: "college", university: "college", collegeuniversity: "college", agent: "agent", agentoptional: "agent", agentoptionalperrow: "agent",
};

export const parseAgentStudentImportCsv = (fileName: string, data: Buffer, actualFieldName?: string) => {
  const { headers, records } = readImportCsv(fileName, data, actualFieldName);
  if (data.length > MAX_LEAD_IMPORT_FILE_BYTES)
    throw new LeadApiError(413, "FILE_TOO_LARGE", "File is too large (max 5 MB)");
  if (records.length - 1 > MAX_LEAD_IMPORT_ROWS)
    throw new LeadApiError(400, "TOO_MANY_ROWS", `CSV has too many rows (max ${MAX_LEAD_IMPORT_ROWS})`);
  const keys = headers.map((header) => {
    const normalized = header.toLowerCase().replace(/[\s./_()*-]/g, "");
    return agentStudentHeaderAliases[normalized] ?? normalized;
  });
  const supported = new Set(Object.values(agentStudentHeaderAliases));
  const blank = headers.flatMap((header, index) => header ? [] : [String(index + 1)]);
  const unknown = headers.filter((header, index) => header && !supported.has(keys[index]!));
  const seen = new Set<string>();
  const duplicates = headers.filter((header, index) => {
    const key = keys[index]!;
    if (!header || !supported.has(key)) return false;
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  const required = ["firstname", "phone", "dob", "branch", "state"];
  const missing = required.filter((key) => !keys.includes(key));
  const problems = [
    ...(blank.length ? [`Blank headers at column(s): ${blank.join(", ")}`] : []),
    ...(unknown.length ? [`Unknown headers: ${unknown.join(", ")}`] : []),
    ...(duplicates.length ? [`Duplicate headers: ${[...new Set(duplicates)].join(", ")}`] : []),
    ...(missing.length ? [`Missing required headers: ${missing.join(", ")}`] : []),
  ];
  if (problems.length) throw new LeadApiError(400, "INVALID_CSV_HEADERS", problems.join(". "));
  return {
    headers,
    rows: records.slice(1).map(({ record, info }) => ({
      rowNumber: info.lines,
      values: Object.fromEntries(keys.map((key, index) => [key, record[index] ?? ""])),
    })),
  };
};

export const parseDynamicLeadImportCsv = (
  fileName: string,
  data: Buffer,
  actualFieldName?: string,
): ParsedDynamicLeadImportCsv => {
  const { headers, records } = readImportCsv(fileName, data, actualFieldName, true);
  if (records.length - 1 > MAX_LEAD_IMPORT_ROWS)
    throw new LeadApiError(
      400,
      "TOO_MANY_ROWS",
      `CSV has too many rows (max ${MAX_LEAD_IMPORT_ROWS})`,
    );
  const warnings: string[] = [];
  headers.forEach((label, index) => {
    if (!label)
      warnings.push(
        `Column ${index + 1} has no header and will be labeled Column ${index + 1}`,
      );
  });
  const rows = records.slice(1).map(({ record, info }) => ({
    rowNumber: info.lines,
    values: Object.fromEntries(
      headers.map((_, index) => [String(index), record[index] ?? ""]),
    ),
  }));
  return {
    headers: headers.map((label, index) => ({
      index,
      label: label || `Column ${index + 1}`,
    })),
    rows,
    warnings,
  };
};

export const safeImportRowCopy = (values: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      sanitizeImportText(value),
    ]),
  );
