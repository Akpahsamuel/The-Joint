package email

import (
	"fmt"
	"net/smtp"
	"strings"
)

// Sender delivers transactional mail. Tests use Memory.
type Sender interface {
	Send(to, subject, body string) error
}

// Disabled is a no-op sender used when SMTP is not configured.
type Disabled struct{}

func (Disabled) Send(to, subject, body string) error { return nil }

// Memory records sends for tests. Never log bodies in production code paths.
type Memory struct {
	Messages []Message
}

type Message struct {
	To      string
	Subject string
	Body    string
}

func (m *Memory) Send(to, subject, body string) error {
	m.Messages = append(m.Messages, Message{To: to, Subject: subject, Body: body})
	return nil
}

// SMTP sends via net/smtp.
type SMTP struct {
	Host string
	Port int
	User string
	Pass string
	From string
}

func (s SMTP) Send(to, subject, body string) error {
	addr := fmt.Sprintf("%s:%d", s.Host, s.Port)
	msg := strings.Join([]string{
		"From: " + s.From,
		"To: " + to,
		"Subject: " + subject,
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"",
		body,
	}, "\r\n")
	var auth smtp.Auth
	if s.User != "" {
		auth = smtp.PlainAuth("", s.User, s.Pass, s.Host)
	}
	return smtp.SendMail(addr, auth, s.From, []string{to}, []byte(msg))
}
