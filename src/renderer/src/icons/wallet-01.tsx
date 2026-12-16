import PropTypes from 'prop-types'

const Wallet01 = ({ className }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 20 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`${className}`}
  >
    <path
      d="M13.3333 11.6667H13.3417M2.5 4.16667V15.8333C2.5 16.7538 3.24619 17.5 4.16667 17.5H15.8333C16.7538 17.5 17.5 16.7538 17.5 15.8333V7.5C17.5 6.57953 16.7538 5.83333 15.8333 5.83333H4.16667C3.24619 5.83333 2.5 5.08714 2.5 4.16667ZM2.5 4.16667C2.5 3.24619 3.24619 2.5 4.16667 2.5H14.1667M13.75 11.6667C13.75 11.8968 13.5635 12.0833 13.3333 12.0833C13.1032 12.0833 12.9167 11.8968 12.9167 11.6667C12.9167 11.4365 13.1032 11.25 13.3333 11.25C13.5635 11.25 13.75 11.4365 13.75 11.6667Z"
      stroke="currentColor"
      strokeWidth="1.67"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)
Wallet01.propTypes = {
  className: PropTypes.string
}

export default Wallet01
