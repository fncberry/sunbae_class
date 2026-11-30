// 강의 자료(PDF) 서버 처리: 쪽수 세기, 받는 사람 학번 찍기.
// 원본은 비공개 버킷 lecture-materials에 있고, 수강생에게는 학번을 찍은 사본(material-copies)만 잠깐 열어 준다.

import "server-only";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

export const MATERIAL_BUCKET = "lecture-materials";
export const COPY_BUCKET = "material-copies";
/** 사본 받기 주소가 살아 있는 시간(초) */
export const COPY_URL_SECONDS = 120;
/** 이보다 오래된 사본은 지운다(분) */
export const COPY_KEEP_MINUTES = 10;

export function materialPath(lectureId: string, materialId: string) {
  return `${lectureId}/${materialId}.pdf`;
}

/** PDF를 열 수 있으면 쪽수, 아니면 null (암호가 걸렸거나 깨진 파일) */
export async function countPdfPages(bytes: ArrayBuffer): Promise<number | null> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    const n = doc.getPageCount();
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}

/**
 * 모든 쪽에 받는 사람 표시를 찍는다: 가운데 크게 비스듬히 + 아래쪽 작게.
 * 기본 글꼴(Helvetica)은 한글을 못 쓰므로 학번·날짜 같은 영문·숫자만 넣는다.
 */
export async function stampPdf(bytes: ArrayBuffer, mark: string, footer: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const gray = rgb(0.45, 0.45, 0.45);

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const size = Math.max(18, Math.min(width, height) / 9);
    const textWidth = font.widthOfTextAtSize(mark, size);
    // 45도로 눕혀서 가운데를 지나게 둔다
    const angle = Math.PI / 4;
    page.drawText(mark, {
      x: width / 2 - (textWidth / 2) * Math.cos(angle),
      y: height / 2 - (textWidth / 2) * Math.sin(angle),
      size,
      font,
      color: gray,
      opacity: 0.13,
      rotate: degrees(45),
    });

    const small = 8;
    page.drawText(footer, {
      x: Math.max(12, width - font.widthOfTextAtSize(footer, small) - 16),
      y: 10,
      size: small,
      font,
      color: gray,
      opacity: 0.55,
    });
  }

  return doc.save();
}

/** Content-Disposition용 파일 이름: 한글은 filename*로, 기본 이름은 영문으로 */
export function downloadName(title: string) {
  const safe = title.replace(/[\\/:*?"<>|\r\n]+/g, " ").trim().slice(0, 60) || "material";
  return `${safe}.pdf`;
}
