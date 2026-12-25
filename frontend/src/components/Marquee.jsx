const ITEMS =
  'PDF ✦ JPG ✦ PNG ✦ A4 ✦ A3 ✦ Colour ✦ B/W ✦ Token ✦ Pickup ✦ '

export default function Marquee() {
  return (
    <div className="mq" aria-hidden="true">
      <div className="mqt">
        <span>{ITEMS}</span>
        <span>{ITEMS}</span>
      </div>
    </div>
  )
}
