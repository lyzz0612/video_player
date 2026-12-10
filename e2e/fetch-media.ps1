# 下载一批公开测试视频（H.264 / H.265 / MKV / WebM），供 make-library.mjs 搭片库。
# 素材来自 test-videos.co.uk（Blender 开放电影片段）、samplelib.com、filesamples.com、MDN（CC0）。
param([string]$Dir = 'D:\vp-media')

New-Item -ItemType Directory -Force $Dir | Out-Null

$list = [ordered]@{
  'bbb-h264-720.mp4'       = 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_5MB.mp4'
  'jellyfish-h264-720.mp4' = 'https://test-videos.co.uk/vids/jellyfish/mp4/h264/720/Jellyfish_720_10s_5MB.mp4'
  'sintel-h264-720.mp4'    = 'https://test-videos.co.uk/vids/sintel/mp4/h264/720/Sintel_720_10s_5MB.mp4'
  'bbb-h265-720.mp4'       = 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h265/720/Big_Buck_Bunny_720_10s_5MB.mp4'
  'bbb-720.mkv'            = 'https://test-videos.co.uk/vids/bigbuckbunny/mkv/720/Big_Buck_Bunny_720_10s_5MB.mkv'
  'sample-30s.mp4'         = 'https://samplelib.com/lib/preview/mp4/sample-30s.mp4'
  'sample-1280x720.mp4'    = 'https://filesamples.com/samples/video/mp4/sample_1280x720.mp4'
  'flower.mp4'             = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
  'flower.webm'            = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm'
}

foreach ($name in $list.Keys) {
  $out = Join-Path $Dir $name

  if (-not (Test-Path $out)) {
    curl.exe -s -L --max-time 180 -o $out $list[$name]
  }

  '{0,-24} {1,10}' -f $name, (Get-Item $out).Length
}
