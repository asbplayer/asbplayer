FROM golang:1.27-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -o /asbplayer-server ./cmd/server

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /asbplayer-server /asbplayer-server
EXPOSE 8080
ENTRYPOINT ["/asbplayer-server"]
