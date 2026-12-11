import test from 'node:test'
import assert from 'node:assert/strict'
import { parseApod, htmlToText, sizedImage } from '../src/game/universe/apod.js'

const sample = [
  { date: '2026-12-01', title: 'Old', media_type: 'image', explanation: 'x', hdurl: 'https://assets.science.nasa.gov/a.jpg?w=10&h=10' },
  {
    date: '2026-12-02', title: 'The Curious Case of Abell 35', media_type: 'image',
    explanation: '<p>What&#8217;s <a href="#">this</a>?&nbsp;A nebula.</p>',
    copyright: '<a href="https://x">Aldo Zanetti</a>', alt: 'A smudge of gas',
    permalink: 'https://science.nasa.gov/image-article/apod-2026-december-2/',
    hdurl: 'https://assets.science.nasa.gov/img.jpg?w=5733&h=4325&fit=clip',
  },
]

test('가장 최근 날짜를 고르고 HTML을 텍스트로 바꾼다', () => {
  const a = parseApod(sample)
  assert.equal(a.date, '2026-12-02')
  assert.equal(a.text, 'What’s this ? A nebula.')
  assert.equal(a.copyright, 'Aldo Zanetti')
  assert.equal(a.link, 'https://science.nasa.gov/image-article/apod-2026-december-2/')
  assert.equal(a.video, null)
})

test('이미지는 카드 폭으로 줄이고 h는 뺀다', () => {
  const u = new URL(sizedImage('https://assets.science.nasa.gov/img.jpg?w=5733&h=4325&fit=clip'))
  assert.equal(u.searchParams.get('w'), '1200')
  assert.equal(u.searchParams.get('h'), null)
})

test('영상이면 이미지 대신 링크', () => {
  const a = parseApod({ date: '2026-12-03', title: 'V', media_type: 'video', permalink: 'https://p' })
  assert.equal(a.img, null)
  assert.equal(a.video, 'https://p')
})

test('빈 응답은 에러', () => {
  assert.throws(() => parseApod([]))
  assert.equal(htmlToText(null), '')
})
