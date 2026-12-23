module Data.Generic.Rep where

data NoConstructors
data NoArguments = NoArguments
data Sum a b = Inl a | Inr b
data Product a b = Product a b
newtype Constructor (name :: Symbol) a = Constructor a
newtype Argument a = Argument a

class Generic a rep | a -> rep where
  from :: a -> rep
  to :: rep -> a
