import { useEffect, useRef, useState } from 'react'
import Button from '../components/Button'
import Chip from '../components/Chip'
import Marquee from '../components/Marquee'
import Ticket from '../components/Ticket'
import { useReveal } from '../hooks/useReveal'

const STEPS = [
  {
    icon: '📤',
    title: 'Upload',
    text: 'Add a PDF, JPG or PNG up to 10 MB.',
    color: 'var(--lem)',
  },
  {
    icon: '📍',
    title: 'Pick a shop',
    text: 'See distance, queue and price before you choose.',
    color: 'var(--mint)',
  },
  {
    icon: '💳',
    title: 'Pay',
    text: 'Scan the shop QR or pay by UPI.',
    color: 'var(--pink)',
  },
  {
    icon: '🎟',
    title: 'Collect',
    text: 'Show your token. Your file is already printed.',
    color: 'var(--org)',
  },
]

function PhoneMockup({ active }) {
  return (
    <div className="phone" aria-hidden="true">
      <div className="phone-notch" />
      <div className="phone-screen">
        <div className={`phone-ui ${active === 0 ? 'on' : ''}`.trim()}>
          <div className="phone-top">Upload</div>
          <div className="phone-file">
            <span className="phone-ico">PDF</span>
            <div>
              <b>notes.pdf</b>
              <small>20 pages · A4</small>
            </div>
          </div>
          <div className="phone-bar">
            <i style={{ width: '72%' }} />
          </div>
          <div className="phone-btn" style={{ background: 'var(--vio)', color: 'var(--on-vio)' }}>
            Uploading…
          </div>
        </div>

        <div className={`phone-ui ${active === 1 ? 'on' : ''}`.trim()}>
          <div className="phone-top">Choose a shop</div>
          <div className="phone-shop sel">
            <b>Sai Xerox &amp; Prints</b>
            <small>1.2 km · ₹40</small>
          </div>
          <div className="phone-shop">
            <b>City Prints</b>
            <small>2.0 km · ₹44</small>
          </div>
          <div className="phone-shop">
            <b>Quick Copy</b>
            <small>2.4 km · ₹38</small>
          </div>
        </div>

        <div className={`phone-ui ${active === 2 ? 'on' : ''}`.trim()}>
          <div className="phone-top">Pay</div>
          <div className="phone-qr">QR</div>
          <div className="phone-row">
            <b>Total</b>
            <b>₹40</b>
          </div>
          <div className="phone-btn" style={{ background: 'var(--mint)', color: '#17142e' }}>
            Pay by UPI
          </div>
        </div>

        <div className={`phone-ui ${active === 3 ? 'on' : ''}`.trim()}>
          <div className="phone-top">Token</div>
          <div className="phone-token">
            <small>Sai Xerox &amp; Prints</small>
            <b>#17</b>
            <span>Ready soon</span>
          </div>
          <div className="phone-btn" style={{ background: 'var(--org)', color: '#17142e' }}>
            Show at counter
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Landing() {
  const stepRefs = useRef([])
  const [active, setActive] = useState(0)
  const bandRef = useReveal({ y: 20 })
  const ownerRef = useReveal({ y: 20 })

  useEffect(() => {
    const nodes = stepRefs.current.filter(Boolean)
    if (!nodes.length) return undefined

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          const index = Number(entry.target.dataset.index)
          if (Number.isInteger(index)) setActive(index)
        })
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: 0 }
    )

    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])

  return (
    <>
      <div className="wrap hero">
        <div>
          <Chip color="p">No more standing in line</Chip>
          <h1 style={{ marginTop: 18 }}>
            <span className="ln">
              <span>Send it from</span>
            </span>
            <span className="ln">
              <span>your phone.</span>
            </span>
            <span className="ln">
              <span className="hl">Pick it up</span>
            </span>
            <span className="ln">
              <span className="hl">with a token.</span>
            </span>
          </h1>
          <p className="lead">
            Upload your PDF, choose a shop near you, pay online and walk in when
            your number is ready.
          </p>
          <div className="row">
            <Button variant="violet" to="/order">
              Send a file
            </Button>
            <Button variant="white" to="/shops">
              Find shops near me
            </Button>
          </div>
        </div>

        <Ticket
          className="drop-in"
          shopName="Sai Xerox & Prints"
          token="17"
          chips={
            <>
              <Chip color="m">Paid</Chip>
              <Chip>Printing</Chip>
            </>
          }
          progress={66}
          note="Ready in about 6 minutes. We will tell you the moment it is done."
        />
      </div>

      <Marquee />

      <section className="story" id="story">
        <div className="story-split">
          <div className="story-phone">
            <PhoneMockup active={active} />
          </div>

          <div className="story-steps">
            <h2>Four taps from file to pickup</h2>
            {STEPS.map((step, i) => (
              <div
                key={step.title}
                className="story-step"
                data-index={i}
                ref={(node) => {
                  stepRefs.current[i] = node
                }}
              >
                <div className={`card sc ${i === active ? 'act' : ''}`.trim()}>
                  <div className="ico" style={{ background: step.color }}>
                    <span aria-hidden="true">{step.icon}</span>
                  </div>
                  <h3>
                    {i + 1}. {step.title}
                  </h3>
                  <p className="mut" style={{ marginTop: 8 }}>
                    {step.text}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap sec split" ref={bandRef}>
          <div>
            <h2>Your file does not stay online</h2>
            <p style={{ marginTop: 14, maxWidth: '44ch' }}>
              The shop sees your document only to print it. When the order is
              marked ready or cancelled, the file is deleted for good.
            </p>
          </div>
          <div className="card">
            <h3>What you see before you pay</h3>
            <div className="sum">
              <dl>
                <dt>20 pages × 2 copies</dt>
                <dd>40 sheets</dd>
                <dt>B/W rate</dt>
                <dd>₹2/page</dd>
              </dl>
              <div className="tot">
                <span>Total</span>
                <span>₹80</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="sec wrap">
        <div className="split" ref={ownerRef}>
          <div
            className="card"
            style={{ background: 'var(--mint)', color: '#17142E' }}
          >
            <h3>Own a print shop?</h3>
            <p style={{ margin: '10px 0 18px' }}>
              Set your rates once, lock them, and watch orders arrive on a live
              board. No more shouting out numbers.
            </p>
            <Button variant="white" to="/owner">
              Open the shop board
            </Button>
          </div>
          <div>
            <h2>Less waiting for everyone</h2>
            <p className="mut" style={{ marginTop: 14, maxWidth: '44ch' }}>
              Customers skip the crowd. Shops print in order, in peace, and get
              paid before they start.
            </p>
          </div>
        </div>
      </section>
    </>
  )
}
