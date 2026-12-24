#!/usr/bin/env bash
# Downloads the public sample .msg files the MSG reader is checked against into
# packages/mail/corpus/msg/. They are never committed; the tests that use them skip when
# the folder is absent. Both sources are pinned to a commit so a re-download gives the same files.
#
#   poi/        Apache POI's test-data/hsmf (Apache-2.0)
#   msgreader/  the test files of @kenjiuno/msgreader (Apache-2.0)
set -euo pipefail

cd "$(dirname "$0")/.."
dest=corpus/msg

poi_base=https://raw.githubusercontent.com/apache/poi/98a49de36022f595bb96b9a928d26d35e43c4e21/test-data/hsmf
msgreader_base=https://raw.githubusercontent.com/HiraokaHyperTools/msgreader/3ac08a088d32f120e3ec4e8e917a26820d24dc3e

poi_files=(
  '51873.msg'
  '53784_fails.msg'
  '53784_succeeds.msg'
  '58214_extracted_attachment.msg'
  '58214_with_attachment.msg'
  'ASCII_CP1251_LCID1049.msg'
  'ASCII_UTF-8_CP1252_LCID1031.msg'
  'ASCII_UTF-8_CP1252_LCID1031_HTML.msg'
  'HTMLBodyBinary_CP1251.msg'
  'HTMLBodyBinary_UTF-8.msg'
  'attachment_msg_inlineImg.msg'
  'attachment_msg_pdf.msg'
  'attachment_test_msg.msg'
  'blank.msg'
  'bug66335.msg'
  'chinese-traditional.msg'
  'clusterfuzz-testcase-minimized-POIHSMFFuzzer-4735011465854976.msg'
  'clusterfuzz-testcase-minimized-POIHSMFFuzzer-4848576776503296.msg'
  'clusterfuzz-testcase-minimized-POIHSMFFuzzer-5336473854148608.msg'
  'cyrillic_message.msg'
  'example_received_regular.msg'
  'example_received_unicode.msg'
  'example_sent_regular.msg'
  'example_sent_unicode.msg'
  'keywords.msg'
  'logsat.com_signatures_valid.msg'
  'lots-of-recipients.msg'
  'message_1979.msg'
  'message_1980.msg'
  'message_1981.msg'
  'message_extra_hyphen_submission_chunk.msg'
  'message_normal_submission_chunk.msg'
  'msgClassAppointment.msg'
  'msgClassContact.msg'
  'msgClassPost.msg'
  'msgClassStickyNote.msg'
  'msgClassTask.msg'
  'no_recipient_address.msg'
  'outlook_30_msg.msg'
  'quick.msg'
  'simple_test_msg.msg'
)

msgreader_files=(
  'data/test.msg'
  'test/200 recipients.msg'
  'test/7 days  everyday.msg'
  'test/A black friday (w tz).msg'
  'test/A black friday (wo tz).msg'
  'test/A daily 1.msg'
  'test/A memo.msg'
  'test/A monthly 1.msg'
  'test/A schedule.msg'
  'test/A weekly 1.msg'
  'test/A yearly 1.msg'
  'test/Appointment sample EST.msg'
  'test/Attach sample eml received.msg'
  'test/Attach sample eml sent.msg'
  'test/Friday Lunch.msg'
  'test/Hello +CJK.msg'
  'test/Lanch time  every friday  in 2023 chgs1.msg'
  'test/Lanch time  every friday  in 2023 chgs2.msg'
  'test/Lanch time  every friday  in 2023 org.msg'
  'test/Many entities.msg'
  'test/Outer mail.msg'
  'test/Simple.msg'
  'test/Subject.msg'
  'test/attachAndInline.msg'
  'test/attachmentFiles.msg'
  'test/attachmentsOrder.msg'
  'test/contactAnsi.msg'
  'test/contactUnicode.msg'
  'test/htmlLink.msg'
  'test/htmlLink2.msg'
  'test/longerDifat.msg'
  'test/longerFat.msg'
  'test/msgInMsg.msg'
  'test/msgInMsgInMsg.msg'
  'test/newOutlook Microsoft Outlook test.msg'
  'test/nonUnicodeCP932.msg'
  'test/nonUnicodeMail.msg'
  'test/sent.msg'
  'test/sent2.msg'
  'test/test1.msg'
  'test/test2.msg'
  'test/unicode1.msg'
  'test/voteItems.msg'
  'test/voteNo.msg'
  'test/voteYes.msg'
  'test3/cyclicDirTree.msg'
  'test3/cyclicFatRing.msg'
)

download() {
  local url=$1 target=$2
  if [ ! -s "$target" ]; then
    mkdir -p "$(dirname "$target")"
    curl -fsSL --retry 3 --max-time 120 -o "$target" "${url// /%20}"
  fi
}

for name in "${poi_files[@]}"; do
  download "$poi_base/$name" "$dest/poi/$name"
done

for path in "${msgreader_files[@]}"; do
  # test/ and test3/ never reuse a file name, so the folders are flattened; data/test.msg keeps its folder name.
  target=${path#test/}
  target=${target#test3/}
  download "$msgreader_base/$path" "$dest/msgreader/${target//\//-}"
done

echo "$(find "$dest" -type f -name '*.msg' | wc -l | tr -d ' ') sample files in $dest"
