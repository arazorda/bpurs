module Main where

-- Lone UTF-16 surrogates in PureScript String literals (PsString slow path)
highSurrogate :: String
highSurrogate = "\xD800"

lowSurrogate :: String
lowSurrogate = "\xDC00"

maxSurrogate :: String
maxSurrogate = "\xDFFF"

mixedSurrogates :: String
mixedSurrogates = "pre-\xD800-mid-\xDC00-post"

surrogateLabel :: { "\xD800" :: Int, "\xDC00" :: String }
surrogateLabel = { "\xD800": 1, "\xDC00": highSurrogate }
