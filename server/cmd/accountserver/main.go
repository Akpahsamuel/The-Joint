package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	"taverntown/server/internal/api"
	"taverntown/server/internal/config"
	"taverntown/server/internal/drip"
	"taverntown/server/internal/email"
	"taverntown/server/internal/store"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))
	cfg, err := config.Load()
	if err != nil {
		log.Error("config", "err", err.Error())
		os.Exit(1)
	}
	st, err := store.Open(cfg.DBPath)
	if err != nil {
		log.Error("store", "err", err.Error())
		os.Exit(1)
	}
	defer st.Close()

	funder, err := drip.NewFunder(drip.Options{
		RPCURL:      cfg.RPCURL,
		ChainID:     cfg.ChainID,
		Mnemonic:    cfg.FunderMnemonic,
		FloorUgnot:  cfg.DripFloorUgnot,
		AmountUgnot: cfg.DripUgnot,
	})
	if err != nil {
		log.Error("funder", "err", err.Error())
		os.Exit(1)
	}
	log.Info("funder ready", "address", funder.Address(), "chain", cfg.ChainID)

	var mail email.Sender = email.Disabled{}
	if cfg.SMTPEnabled() {
		mail = email.SMTP{
			Host: cfg.SMTPHost,
			Port: cfg.SMTPPort,
			User: cfg.SMTPUser,
			Pass: cfg.SMTPPass,
			From: cfg.SMTPFrom,
		}
		log.Info("smtp enabled", "host", cfg.SMTPHost, "from", cfg.SMTPFrom)
	} else {
		log.Info("smtp disabled: password-reset emails will not be sent (set SMTP_HOST and SMTP_FROM to enable)")
	}
	if cfg.GoogleEnabled() {
		log.Info("google sign-in enabled", "redirect", cfg.GoogleRedirectURL)
	} else {
		log.Info("google sign-in disabled (set GOOGLE_CLIENT_ID to enable)")
	}

	srv := api.New(cfg, st, funder, mail, log)
	go func() {
		log.Info("listening", "addr", cfg.Listen, "origin", cfg.AllowedOrigin)
		if err := srv.ListenAndServe(); err != nil {
			log.Error("server stopped", "err", err.Error())
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	log.Info("shutdown complete")
}
